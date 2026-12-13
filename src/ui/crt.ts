import { BLUR_FS, CRT_FS, VS, shader, target } from './crtShader';

// «Pantalla: CRT»: la página entera (juego, menús, ventanas) pasa por el shader de crtemu
// (crtview), sin pedir ningún permiso. Usa «HTML-in-Canvas» de Chrome (hace falta su prueba
// de origen para el dominio del juego, en index.html; sin ella la opción no sale): #app se mete
// dentro de un <canvas layoutsubtree> en 2D, donde sigue funcionando y recibiendo los clics, y el lienzo la
// dibuja (drawElementImage) cada vez que cambia. Encima, otro lienzo (WebGL, sin clics) toma esa
// imagen y la pinta pasada por el shader. Solo Chrome/Edge de ordenador; en los demás la opción
// no sale. Si en unos segundos no llega ninguna imagen buena, se apaga solo (onFail) y vuelve
// la pantalla normal.

type HicCanvas = HTMLCanvasElement & {
  requestPaint?: () => void; onpaint: (() => void) | null;
  updateElementGeometry?: (el: Element, o: { canvasTransform?: DOMMatrixInit }) => void;
};
type HicCtx = CanvasRenderingContext2D & { drawElementImage(el: Element, x: number, y: number): DOMMatrix | undefined };

/** ¿Se puede ofrecer aquí? (ordenador y HTML-in-Canvas activo) */
export const crtAvailable = () =>
  typeof CanvasRenderingContext2D !== 'undefined' && 'drawElementImage' in CanvasRenderingContext2D.prototype
  && typeof matchMedia === 'function' && !matchMedia('(pointer: coarse)').matches;

// Persistencia del fósforo: lo nuevo, o lo de antes un poco apagado (crtemu: accumulate/blend).
const MAX_FS = `
precision mediump float;
varying vec2 uv;
uniform sampler2D tex0;
uniform sampler2D tex1;
uniform float keep;
void main() { gl_FragColor = max(texture2D(tex0, uv), texture2D(tex1, uv) * keep); }`;
const COPY_FS = `
precision mediump float;
varying vec2 uv;
uniform sampler2D tex0;
void main() { gl_FragColor = texture2D(tex0, uv); }`;

/** Cómo va (para depurar en la consola: __crt). */
const status = { stage: 'parado', paints: 0, frames: 0, error: '' };
(globalThis as unknown as { __crt: typeof status }).__crt = status;
const fail = (e: unknown, where: string) => { status.error = `${where}: ${e instanceof Error ? e.message : String(e)}`; console.error('CRT —', status.error); };

let running: { stop: () => void } | null = null;

/**
 * Dados 3D: dentro del lienzo, Chrome pinta el 3D «aplanado» y ya no esconde las caras de atrás
 * (backface-visibility), así que una trasera tapaba a una delantera. Aquí se mira hacia dónde
 * apunta cada cara (sus transformaciones y las de sus padres, ya interpoladas si está girando o
 * rodando) y se esconden las que miran hacia atrás. Un cubo es convexo: las visibles no se tapan.
 */
function cullDice(root: HTMLElement, reset = false) {
  for (const face of root.querySelectorAll<HTMLElement>('.die3d .face')) {
    let hide = false;
    if (!reset) {
      let m = new DOMMatrix();
      for (let el: HTMLElement | null = face; el && !el.classList.contains('die3d-scene') && !el.classList.contains('die3d-flight'); el = el.parentElement) {
        const t = getComputedStyle(el).transform;
        if (t && t !== 'none') m = new DOMMatrix(t).multiply(m);
      }
      hide = m.m33 < 0.01; // la normal de la cara (0,0,1) apunta hacia dentro (o de canto)
    }
    if ((face.dataset.back === '1') !== hide) {
      face.dataset.back = hide ? '1' : '';
      face.style.visibility = hide ? 'hidden' : '';
    }
  }
}

export function startCrt(onFail: () => void) {
  if (running || !crtAvailable()) return;
  const app = document.getElementById('app');
  if (!app?.parentElement) return;
  Object.assign(status, { stage: 'arrancando', paints: 0, frames: 0, error: '' });

  // El lienzo de la página (2D): #app dentro, que sigue funcionando y recibiendo clics.
  const page = document.createElement('canvas') as HicCanvas;
  page.className = 'crt-page';
  page.setAttribute('layoutsubtree', '');   // nombre antiguo (hasta Chrome 156)
  page.setAttribute('content', 'drawable');  // nombre nuevo
  app.parentElement.insertBefore(page, app);
  page.appendChild(app);
  app.setAttribute('drawable', '');
  const ctx = page.getContext('2d') as HicCtx | null;

  // El lienzo del efecto (WebGL), encima de todo y sin recibir clics.
  const screen = document.createElement('canvas');
  screen.className = 'crt-screen';
  screen.setAttribute('aria-hidden', 'true');
  page.after(screen);
  const gl = screen.getContext('webgl', { antialias: false, alpha: false, preserveDrawingBuffer: false });

  let raf = 0, watchdog: ReturnType<typeof setTimeout> | null = null;
  let unwatch = () => {};
  const undo = () => {
    unwatch();
    cullDice(app, true);
    cancelAnimationFrame(raf);
    if (watchdog) clearTimeout(watchdog);
    removeEventListener('resize', resize);
    app.removeAttribute('drawable');
    page.parentElement?.insertBefore(app, page);
    page.remove();
    screen.remove();
  };
  const giveUp = (why: string) => {
    if (!running) return;
    fail(why, 'apagado');
    running = null;
    undo();
    status.stage = 'apagado por fallo';
    onFail();
  };

  let crt: WebGLProgram, blur: WebGLProgram, max: WebGLProgram, copy: WebGLProgram;
  if (!ctx || !gl) { fail('sin contexto 2D o WebGL', 'inicio'); undo(); onFail(); return; }
  try {
    crt = shader(gl, VS, CRT_FS); blur = shader(gl, VS, BLUR_FS); max = shader(gl, VS, MAX_FS); copy = shader(gl, VS, COPY_FS);
  } catch (e) { fail(e, 'shader'); undo(); onFail(); return; }
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 0, 0, 1, -1, 1, 0, 1, 1, 1, 1, -1, 1, 0, 1]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0);
  const pageTex = gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_2D, pageTex);
  for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);

  // El efecto se hace a la resolución de la pantalla (en Retina, a 1,5: casi tan nítido y con
  // bastante menos trabajo; nunca menos que la pantalla, o la página se estira y se ve borrosa)
  // y los desenfoques a la mitad (son borrosos de todas formas). La página se dibuja 1:1.
  type Target = { tex: WebGLTexture; fb: WebGLFramebuffer; w: number; h: number };
  let w = 0, h = 0, accA: Target, accB: Target, blurA: Target, tmpFull: Target, tmpHalf: Target;
  const made: Target[] = [];
  const mk = (tw: number, th: number): Target => { const t = { ...target(gl!, tw, th), w: tw, h: th }; made.push(t); return t; };
  function resize() {
    const dpr = devicePixelRatio || 1;
    page.width = Math.round(innerWidth * dpr);
    page.height = Math.round(innerHeight * dpr);
    const k = Math.min(dpr, 1.5);
    w = screen.width = Math.round(innerWidth * k);
    h = screen.height = Math.round(innerHeight * k);
    made.splice(0).forEach((t) => { gl!.deleteTexture(t.tex); gl!.deleteFramebuffer(t.fb); });
    const hw = Math.max(1, w >> 1), hh = Math.max(1, h >> 1);
    [accA, accB, tmpFull] = [mk(w, h), mk(w, h), mk(w, h)];
    [blurA, tmpHalf] = [mk(hw, hh), mk(hw, hh)];
    page.requestPaint?.();
  }
  resize();
  addEventListener('resize', resize);

  // Cada vez que la página cambia, el navegador avisa (paint) y se dibuja en el lienzo 2D. Hay que
  // dibujarla en cada aviso: es lo que le dice al navegador dónde está cada cosa para los clics
  // (si se salta alguno, dejan de funcionar).
  let dirty = false;
  page.onpaint = () => {
    try {
      ctx.reset();
      ctx.drawElementImage(app, 0, 0);
      // Los clics: hay que decirle al navegador dónde está dibujada la página (en el lienzo, a
      // su escala de píxeles); si no, los clics se los queda el lienzo y no llegan a nada.
      page.updateElementGeometry?.(app, { canvasTransform: new DOMMatrix().scale(page.width / innerWidth) });
      status.paints++;
      dirty = true;
    } catch (e) { fail(e, 'paint'); }
  };
  page.requestPaint?.();

  // Chrome (en esta prueba) no siempre avisa cuando la página cambia (p. ej. al montarse el
  // juego), así que el redibujado también se pide desde aquí: cuando la página cambia, cuando
  // se usa (ratón, teclado, rueda), mientras corre una animación o transición y, por si acaso,
  // dos veces por segundo. Como mucho una vez por fotograma.
  let want = false, moving = 0;
  const ask = () => { want = true; };
  const mo = new MutationObserver(ask);
  mo.observe(app, { subtree: true, childList: true, attributes: true, characterData: true });
  const INPUT = ['pointermove', 'pointerdown', 'pointerup', 'wheel', 'keydown', 'input', 'scroll'] as const;
  INPUT.forEach((t) => addEventListener(t, ask, { capture: true, passive: true }));
  const begin = () => { moving++; }, end = () => { moving = Math.max(0, moving - 1); ask(); };
  const ANIM = [['animationstart', begin], ['animationend', end], ['animationcancel', end], ['transitionrun', begin], ['transitionend', end], ['transitioncancel', end]] as const;
  ANIM.forEach(([t, f]) => app.addEventListener(t, f));
  const heartbeat = setInterval(ask, 500);
  unwatch = () => {
    mo.disconnect(); clearInterval(heartbeat);
    INPUT.forEach((t) => removeEventListener(t, ask, { capture: true }));
    ANIM.forEach(([t, f]) => app.removeEventListener(t, f));
  };

  const pass = (prog: WebGLProgram, to: Target | null, texs: WebGLTexture[], set?: () => void) => {
    gl.useProgram(prog);
    gl.bindFramebuffer(gl.FRAMEBUFFER, to ? to.fb : null);
    gl.viewport(0, 0, to ? to.w : w, to ? to.h : h);
    texs.forEach((t, i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, t); });
    set?.();
    gl.drawArrays(gl.TRIANGLE_FAN, 0, 4);
    gl.activeTexture(gl.TEXTURE0);
  };
  const blurInto = (src: WebGLTexture, dst: Target, r: number) => {
    const tmp = dst.w === w ? tmpFull : tmpHalf;
    pass(blur, tmp, [src], () => { gl.uniform1i(gl.getUniformLocation(blur, 'tex'), 0); gl.uniform2f(gl.getUniformLocation(blur, 'blur'), r / w, 0); });
    pass(blur, dst, [tmp.tex], () => { gl.uniform1i(gl.getUniformLocation(blur, 'tex'), 0); gl.uniform2f(gl.getUniformLocation(blur, 'blur'), 0, r / h); });
  };
  const maxInto = (dst: Target, a: WebGLTexture, b: WebGLTexture, keep: number) =>
    pass(max, dst, [a, b], () => {
      gl.uniform1i(gl.getUniformLocation(max, 'tex0'), 0); gl.uniform1i(gl.getUniformLocation(max, 'tex1'), 1);
      gl.uniform1f(gl.getUniformLocation(max, 'keep'), keep);
    });

  // El proceso de crtemu_present, a 30 fps (el ruido y las líneas se mueven aunque nada cambie).
  // Con la página quieta un rato, el rastro del fósforo ya se ha asentado: solo el último pase.
  const t0 = performance.now();
  let last = 0, have = false, still = 0;
  const frame = (now: number) => {
    raf = requestAnimationFrame(frame);
    cullDice(app);
    if (want || moving > 0) { want = false; page.requestPaint?.(); }
    if (document.hidden || now - last < 24) return; // ~30-40 fps (también en pantallas de 75 o 120 Hz)
    const fresh = dirty;
    if (dirty) {
      try {
        gl.bindTexture(gl.TEXTURE_2D, pageTex);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, page);
        dirty = false; have = true;
      } catch (e) { fail(e, 'textura'); return; }
    }
    if (!have) return;
    last = now;
    still = fresh ? 0 : still + 1;
    if (still < 45) {
      blurInto(accB.tex, blurA, 1.0);            // lo de antes, desenfocado
      maxInto(accA, pageTex, blurA.tex, 0.96);    // lo nuevo, o lo de antes casi igual (fósforo)
      pass(copy, accB, [accA.tex], () => gl.uniform1i(gl.getUniformLocation(copy, 'tex0'), 0));
      maxInto(accA, pageTex, accB.tex, 0.32);     // en pantalla, el rastro mucho más tenue
      blurInto(accA.tex, blurA, 1.0);            // muy desenfocada («fantasma» y resplandor)
    }
    pass(crt, null, [accA.tex, blurA.tex], () => {
      gl.uniform2f(gl.getUniformLocation(crt, 'resolution'), w, h);
      gl.uniform1f(gl.getUniformLocation(crt, 'time'), (1.5 * (now - t0) / 1000) % 1000);
      // Nítido: los colores separados medio píxel de la pantalla (no los 2-3 de crtemu, pensado
      // para juegos de 320 píxeles) y el «fantasma» tenue. Sin el suavizado extra de crtemu.
      gl.uniform1f(gl.getUniformLocation(crt, 'sep'), 0.5 / (0.0009 * w));
      gl.uniform1f(gl.getUniformLocation(crt, 'ghost'), 0.06);
      gl.uniform1i(gl.getUniformLocation(crt, 'backbuffer'), 0);
      gl.uniform1i(gl.getUniformLocation(crt, 'blurbuffer'), 1);
    });
    if (!status.frames++) { screen.classList.add('on'); status.stage = 'funcionando'; }
  };
  raf = requestAnimationFrame(frame);

  // Red de seguridad: sin imagen en 3 s, se apaga y vuelve la página normal (nunca en negro).
  watchdog = setTimeout(() => { watchdog = null; if (!status.frames) giveUp(status.error || 'no llega la imagen de la página'); }, 3000);

  running = { stop() { running = null; undo(); status.stage = 'parado'; } };
}

export function stopCrt() { running?.stop(); }
