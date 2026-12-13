// Dados en 3D con CSS, como los de Hotel: al tirar, cada dado sale de su sitio en el panel,
// vuela al tablero dando botes cada vez más bajos, cae en el resultado, se queda un momento a
// la vista y vuelve. La caída coincide con el final del giro (lo que esperan las fichas).
//
// Cuando te toca tirar, los dados giran solos, despacio, y laten: se tiran pulsándolos, o se
// cogen (arrastrando) y se lanzan con un gesto: salen hacia donde se lanzan, ruedan por el
// tablero rebotando en sus bordes y, cuanto más fuerte, más lejos y más rato.

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { overlayRoot } from './overlays';
import type { DiceRoll } from './useAnimation';
import { reducedMotion, setThrowExtra, speedK } from './timing';

type Slot = 'front' | 'back' | 'right' | 'left' | 'top' | 'bottom';
const SLOTS: Slot[] = ['front', 'back', 'right', 'left', 'top', 'bottom'];
/** Rotación (grados X, Y) que deja cada cara mirando al frente. */
const FACING: Record<Slot, [number, number]> = {
  front: [0, 0], back: [0, 180], right: [0, -90], left: [0, 90], top: [-90, 0], bottom: [90, 0],
};
// Caras opuestas suman 7, como en un dado de verdad.
const NUMBER_SLOT: Record<number, Slot> = { 1: 'front', 6: 'back', 3: 'right', 4: 'left', 5: 'top', 2: 'bottom' };
const PIPS: Record<number, number[]> = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };

type Rot = [number, number];
const IDLE: Rot = [-20, 25];

// Vuelo: cae (lo que dura la tirada), se queda a la vista y vuelve.
const holdMs = () => 700 * speedK();
const backMs = () => 450 * speedK();
// Botes, como fracciones del tiempo hasta caer: un vuelo largo desde el panel y botes cada vez
// más cortos y bajos; luego rueda arrastrándose y se mece un poco al quedarse quieto.
const ARCS: [number, number][] = [[0, 0.3], [0.3, 0.5], [0.5, 0.62], [0.62, 0.69], [0.69, 0.735]];
const ROLL_END = 0.9;
const SPIN_DECAY = 3.6;
const SLIDE_DECAY = 2.8;
const THROWN_SLIDE_DECAY = 4.4;
const decay = (t: number, k: number) => (1 - Math.exp(-k * Math.min(1, t))) / (1 - Math.exp(-k));

const rotFor = (value: number | null): Rot => (value ? FACING[NUMBER_SLOT[value]] : IDLE);

function Faces() {
  return (
    <>
      {/* Núcleo: un cubo macizo algo más pequeño, de esquinas casi vivas, dentro del dado. Tapa
          los huecos de las esquinas redondeadas de las caras (si no, al girar se veía el dado
          hueco y, por las esquinas, el fondo de la pantalla), como en Hotel. */}
      {SLOTS.map((s) => <i key={`core-${s}`} className={`core ${s}`} />)}
      {SLOTS.map((s) => {
        const n = Number(Object.keys(NUMBER_SLOT).find((k) => NUMBER_SLOT[Number(k)] === s));
        return (
          <div key={s} className={`face ${s}`}>
            {Array.from({ length: 9 }, (_, i) => <span key={i} className={PIPS[n].includes(i) ? 'pip' : ''} />)}
          </div>
        );
      })}
    </>
  );
}

// --- Lanzamiento con un gesto ------------------------------------------------------

/** Dónde se soltaron los dados, hacia dónde (unitario) y con qué fuerza (0..1). */
type Throw = { x: number; y: number; dx: number; dy: number; power: number; at: number };
let lastThrow: Throw | null = null;
/** El lanzamiento reciente (lo leen los dos dados: no se borra al leerlo, caduca solo). */
const recentThrow = (): Throw | null => (lastThrow && performance.now() - lastThrow.at < 2500 ? lastThrow : null);

/** Lo que conserva el dado de su impulso en cada choque contra un borde (poco: golpe seco). */
const RESTITUTION = 0.55;
type Box = { left: number; top: number; width: number; height: number };

/** Dónde entra en el rectángulo un rayo que sale de (x, y) hacia (dx, dy); null si no entra. */
function enterRect(x: number, y: number, dx: number, dy: number, minX: number, maxX: number, minY: number, maxY: number): [number, number] | null {
  let t0 = 0, t1 = Infinity;
  for (const [p, d, lo, hi] of [[x, dx, minX, maxX], [y, dy, minY, maxY]] as const) {
    if (Math.abs(d) < 1e-9) { if (p < lo || p > hi) return null; continue; }
    let a = (lo - p) / d, b = (hi - p) / d;
    if (a > b) [a, b] = [b, a];
    t0 = Math.max(t0, a); t1 = Math.min(t1, b);
    if (t0 > t1) return null;
  }
  return [x + dx * t0, y + dy * t0];
}

/**
 * Camino de un dado lanzado, como en una bandeja de dados (el tablero tiene paredes): si se
 * soltó fuera, vuela hasta el tablero; dentro, rueda en línea recta tanto como fuerte fue el
 * gesto y rebota en los bordes, perdiendo impulso en cada choque. `at(s)`: dónde está tras s px.
 */
function bouncePath(t: Throw, die: number, rnd: (a: number) => number, board: Box) {
  const m = die * 0.6 + 6;
  const minX = board.left + m, maxX = board.left + board.width - m;
  const minY = board.top + m, maxY = board.top + board.height - m;
  const inside = (x: number, y: number) => x >= minX && x <= maxX && y >= minY && y <= maxY;
  const a0 = Math.atan2(t.dy, t.dx) + rnd(0.08);
  let dx = Math.cos(a0), dy = Math.sin(a0);
  let x = t.x, y = t.y;
  const pts = [{ x, y, s: 0 }];
  let s = 0;
  if (!inside(x, y)) {
    const hit = enterRect(x, y, dx, dy, minX, maxX, minY, maxY);
    let ex: number, ey: number;
    if (hit) { [ex, ey] = hit; } else {
      const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
      const d = Math.hypot(cx - x, cy - y) || 1;
      dx = (cx - x) / d; dy = (cy - y) / d;
      const h2 = enterRect(x, y, dx, dy, minX, maxX, minY, maxY);
      ex = h2 ? h2[0] : Math.min(maxX, Math.max(minX, x)); ey = h2 ? h2[1] : Math.min(maxY, Math.max(minY, y));
    }
    s += Math.hypot(ex - x, ey - y);
    x = ex; y = ey;
    pts.push({ x, y, s });
  }
  let left = Math.min(board.width, board.height) * (0.15 + 1.8 * t.power);
  const bounces: { at: number; force: number; spin: number }[] = [];
  for (let i = 0; i < 10 && left > 0.5; i++) {
    const tx = dx > 0 ? (maxX - x) / dx : dx < 0 ? (minX - x) / dx : Infinity;
    const ty = dy > 0 ? (maxY - y) / dy : dy < 0 ? (minY - y) / dy : Infinity;
    const wall = Math.max(0, Math.min(tx, ty));
    if (left <= wall) { x += dx * left; y += dy * left; s += left; pts.push({ x, y, s }); break; }
    x += dx * wall; y += dy * wall; s += wall; pts.push({ x, y, s });
    const head = tx <= ty ? Math.abs(dx) : Math.abs(dy);
    bounces.push({ at: s, force: Math.min(1, (left / Math.min(board.width, board.height)) * head * 2), spin: (Math.random() < 0.5 ? -1 : 1) * 120 });
    if (tx <= ty) dx = -dx;
    if (ty <= tx) dy = -dy;
    left = (left - wall) * RESTITUTION;
  }
  const total = s || 1;
  const at = (d: number): [number, number] => {
    for (let i = 1; i < pts.length; i++) {
      const p = pts[i - 1], q = pts[i];
      if (d <= q.s || i === pts.length - 1) {
        const k = q.s > p.s ? Math.min(1, Math.max(0, (d - p.s) / (q.s - p.s))) : 1;
        return [p.x + (q.x - p.x) * k, p.y + (q.y - p.y) * k];
      }
    }
    return [pts[0].x, pts[0].y];
  };
  return { pts, bounces, total, at };
}

/** Dónde va cada dado por el tablero en este instante (sin su apartarse): así, al asentarse, el
 *  uno se aparta del otro y nunca quedan amontonados (se leerían mal las cifras). */
const groundOf: Record<number, [number, number] | undefined> = {};

/** Copia del dado que vuela por encima de todo hasta el tablero y vuelve (como en Hotel). */
function FlyingCube({ from, to, origin, ms, which, onDone }: { from: Rot; to: Rot; origin: HTMLElement; ms: number; which: number; onDone: () => void }) {
  const wrap = useRef<HTMLDivElement>(null);
  const cube = useRef<HTMLDivElement>(null);
  const [box] = useState(() => origin.getBoundingClientRect());
  useLayoutEffect(() => {
    const el = wrap.current, die = cube.current;
    const board = document.querySelector('.board-col .board')?.getBoundingClientRect();
    if (!el || !die || !board) return onDone();
    const size = box.width;
    const onBoard = Math.min(1.25, Math.max(30, board.width * 0.06) / size);
    const rnd = (a: number) => (Math.random() * 2 - 1) * a;
    const bx = box.left + size / 2, by = box.top + size / 2; // su sitio en el panel
    // Lanzado con un gesto: sale de donde se soltó y rueda hacia donde se lanzó (cada dado algo
    // desviado del otro). Si no, cae en un punto al azar del centro, uno junto al otro.
    const th = recentThrow();
    const thrown = th ? { ...th, x: th.x + (which ? 14 : -14), dx: th.dx + rnd(0.12), dy: th.dy + rnd(0.12) } : null;
    const path = thrown ? bouncePath(thrown, size * onBoard, rnd, board) : null;
    const ox = path ? path.pts[0].x : bx, oy = path ? path.pts[0].y : by;
    const tx = board.left + board.width * (0.5 + rnd(0.2) + (which ? 0.07 : -0.07));
    const ty = board.top + board.height * (0.5 + rnd(0.2));
    const dist = Math.hypot(tx - ox, ty - oy) || 1;
    const nx = -(ty - oy) / dist, ny = (tx - ox) / dist;
    const bend = rnd(0.18) * dist;
    const cx = (ox + tx) / 2 + nx * bend, cy = (oy + ty) / 2 + ny * bend;
    const ground = (u: number): [number, number] => {
      if (path) return path.at(u * path.total);
      const a = (1 - u) * (1 - u), b = 2 * u * (1 - u), c = u * u;
      return [a * ox + b * cx + c * tx, a * oy + b * cy + c * ty];
    };
    const power = thrown?.power ?? 0;
    const H0 = board.height * (thrown ? 0.1 + 0.12 * power : 0.16);
    const zSpin = (Math.random() < 0.5 ? -1 : 1) * (300 + Math.random() * 240);
    const spin = (a: number, b: number, turns: number) => {
      const s = Math.random() < 0.5 ? -1 : 1, d = (((b - a) % 360) + 360) % 360;
      return a + (s > 0 ? d : d - 360) + s * 360 * turns;
    };
    const end: Rot = [spin(from[0], to[0], 7 + Math.floor(Math.random() * 2)), spin(from[1], to[1], 5 + Math.floor(Math.random() * 2))];
    const land = ms, hold = land + holdMs(), back = backMs();
    // Lanzado fuerte: al final se mece más rato y más sobre la arista antes de asentarse.
    const rollEnd = ROLL_END - 0.12 * power;
    const rockDeg = 7 + 8 * power, rockTurns = 3 + 2 * power;
    const t0 = performance.now();
    let raf = 0, last = ground(1);

    const place = (gx: number, gy: number, h: number, rx: number, ry: number, rz: number, q = onBoard) => {
      const lift = h / H0;
      const up = Math.min(h, Math.max(0, gy - size * q * 0.6 - 4));
      el.style.transform = `translate(${gx - bx}px, ${gy - by - up}px) scale(${q * (1 + lift * 0.18)})`;
      die.style.transform = `rotateZ(${rz}deg) rotateX(${rx}deg) rotateY(${ry}deg)`;
    };

    const frame = (now: number) => {
      const t = now - t0;
      if (t < land) {
        const k = t / land;
        const u = decay(k / rollEnd, path ? THROWN_SLIDE_DECAY : SLIDE_DECAY);
        const [gx, gy] = ground(u);
        let h = 0;
        for (const [a, b] of ARCS) {
          if (k >= a && k < b) {
            const f = (k - a) / (b - a), span = (b - a) / 0.3;
            h = H0 * span * span * 4 * f * (1 - f);
            break;
          }
        }
        // Cada choque contra un borde: un saltito y un golpe de giro, que se apagan enseguida.
        let jolt = 0;
        if (path) {
          const cur = u * path.total, span = Math.max(8, path.total * 0.03);
          for (const b of path.bounces) {
            const f = (cur - b.at) / span;
            if (f < 0 || f >= 1) continue;
            h += H0 * 0.45 * b.force * 4 * f * (1 - f);
            jolt += b.spin * b.force * (1 - f);
          }
        }
        const g = decay(k / rollEnd, SPIN_DECAY);
        const r = k > rollEnd ? (k - rollEnd) / (1 - rollEnd) : 0;
        const rock = r ? rockDeg * Math.sin(r * Math.PI * rockTurns) * (1 - r) : 0;
        const q = 1 + (onBoard - 1) * Math.min(1, u / 0.4);
        // Al final de la tirada, si el otro dado está demasiado cerca, se apartan (cada uno la
        // mitad, en direcciones opuestas) para que se vean bien las dos cifras.
        groundOf[which] = [gx, gy];
        const other = groundOf[which ? 0 : 1];
        let sx = 0, sy = 0;
        if (other && k > 0.5) {
          const minD = size * onBoard * 1.55;
          let ddx = gx - other[0], ddy = gy - other[1];
          let d = Math.hypot(ddx, ddy);
          if (d < 0.5) { ddx = which ? 1 : -1; ddy = 0; d = 1; }
          if (d < minD) {
            const ramp = Math.min(1, (k - 0.5) / 0.35);
            const push = ((minD - d) / 2) * ramp * ramp * (3 - 2 * ramp);
            sx = (ddx / d) * push;
            sy = (ddy / d) * push;
          }
        }
        place(gx + sx, gy + sy, h, from[0] + (end[0] - from[0]) * g + rock, from[1] + (end[1] - from[1]) * g, zSpin * (1 - g) + jolt, q);
        last = [gx + sx, gy + sy];
      } else if (t < hold) {
        place(last[0], last[1], 0, end[0], end[1], 0);
      } else {
        // Vuelta al panel: se recoge con un arco suave, sin girar.
        const k = Math.min(1, (t - hold) / back);
        const e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
        place(last[0] + (bx - last[0]) * e, last[1] + (by - last[1]) * e, H0 * 0.35 * Math.sin(Math.PI * e), end[0], end[1], 0, onBoard + (1 - onBoard) * e);
        if (k >= 1) return onDone();
      }
      raf = requestAnimationFrame(frame);
    };
    place(ox, oy, 0, from[0], from[1], 0, 1);
    groundOf[which] = undefined;
    raf = requestAnimationFrame(frame);
    return () => { cancelAnimationFrame(raf); groundOf[which] = undefined; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return createPortal(
    <>
      <div ref={wrap} className="die3d-flight" style={{ left: box.left, top: box.top, width: box.width, height: box.height }} aria-hidden>
        <div className="die3d-scene" style={{ '--s': `${box.width}px` } as React.CSSProperties}>
          <div ref={cube} className="die3d" style={{ transform: `rotateX(${from[0]}deg) rotateY(${from[1]}deg)` }}>
            <Faces />
          </div>
        </div>
      </div>
    </>,
    overlayRoot(),
  );
}

// Llamada a tirar: cuando toca pulsar los dados (y solo entonces), giran solos, despacio y sin
// parar, sobre un eje que va cambiando al azar, así van enseñando todas sus caras.
const IDLE_DELAY_MS = 900;
const IDLE_RAMP_MS = 2500;

function useIdleTumble(el: React.RefObject<HTMLDivElement | null>, on: boolean) {
  useEffect(() => {
    const node = el.current;
    if (!node || !on || reducedMotion()) return;
    // Con «Pantalla: CRT» cada cambio repinta la página entera: el giro se actualiza a ~15 fps
    // (es lento, apenas se nota) en vez de a 60.
    const crt = document.documentElement.classList.contains('crt');
    let raf = 0, rx = 0, ry = 0, rz = 0, prev = 0, start = 0, shown = 0;
    const ph = Array.from({ length: 6 }, () => Math.random() * Math.PI * 2);
    const dir = Array.from({ length: 3 }, () => (Math.random() < 0.5 ? -1 : 1));
    const frame = (now: number) => {
      if (!start) { start = now; prev = now; node.style.transition = 'none'; }
      const dt = Math.min(0.05, (now - prev) / 1000); prev = now;
      const t = (now - start) / 1000;
      const ramp = Math.min(1, (now - start) / IDLE_RAMP_MS);
      rx += dir[0] * ramp * (105 + 45 * Math.sin(t * 0.37 + ph[0]) + 25 * Math.sin(t * 0.91 + ph[1])) * dt;
      ry += dir[1] * ramp * (90 + 40 * Math.sin(t * 0.29 + ph[2]) + 20 * Math.sin(t * 0.73 + ph[3])) * dt;
      rz += dir[2] * ramp * (25 * Math.sin(t * 0.21 + ph[4]) + 12 * Math.sin(t * 0.53 + ph[5])) * dt;
      if (!crt || now - shown >= 66) { shown = now; node.style.transform = `rotateX(${rx}deg) rotateY(${ry}deg) rotateZ(${rz}deg)`; }
      raf = requestAnimationFrame(frame);
    };
    const t = setTimeout(() => { raf = requestAnimationFrame(frame); }, IDLE_DELAY_MS);
    return () => {
      clearTimeout(t); cancelAnimationFrame(raf);
      // Vuelve a su cara por el camino corto (sin deshacer todas las vueltas dadas).
      const m = (a: number) => ((a % 360) + 540) % 360 - 180;
      node.style.transition = 'none';
      node.style.transform = `rotateX(${m(rx)}deg) rotateY(${m(ry)}deg) rotateZ(${m(rz)}deg)`;
      void node.offsetWidth;
      node.style.transition = 'transform 0.6s ease-out';
      node.style.transform = '';
    };
  }, [on]); // eslint-disable-line react-hooks/exhaustive-deps
}

/** Lo que hay que arrastrar para que cuente como lanzamiento (si no, es un toque). */
const DRAG_MIN = 10;

/**
 * Coger los dados y lanzarlos con un gesto: al arrastrar, salen de su sitio y van pegados al
 * dedo (o al ratón); al soltarlos, la velocidad del final del gesto da la dirección y la fuerza
 * del lanzamiento y se tiran. Un toque sin arrastrar sigue siendo un clic normal.
 */
function useThrowGesture(box: React.RefObject<HTMLDivElement | null>, press?: () => void) {
  const drag = useRef<{ id: number; x: number; y: number; ox: number; oy: number; pts: { x: number; y: number; t: number }[]; moved: boolean } | null>(null);
  const swallowClick = useRef(false);
  const [held, setHeld] = useState<{ x: number; y: number; size: number } | null>(null);
  const heldEl = useRef<HTMLDivElement | null>(null);
  const at = useRef({ x: 0, y: 0 });
  const carry = (x: number, y: number, vx = 0) => {
    at.current = { x, y };
    const el = heldEl.current;
    if (el) el.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%) rotate(${Math.max(-25, Math.min(25, vx * 14))}deg)`;
  };
  const handlers = {
    onPointerDown: (e: React.PointerEvent) => {
      if (!press || (e.pointerType === 'mouse' && e.button !== 0)) return;
      try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* sin captura */ }
      const r = box.current?.getBoundingClientRect();
      const ox = r ? r.left + r.width / 2 - e.clientX : 0, oy = r ? r.top + r.height / 2 - e.clientY : 0;
      drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, ox, oy, pts: [{ x: e.clientX, y: e.clientY, t: performance.now() }], moved: false };
    },
    onPointerMove: (e: React.PointerEvent) => {
      const d = drag.current;
      if (!d || d.id !== e.pointerId) return;
      const now = performance.now();
      d.pts.push({ x: e.clientX, y: e.clientY, t: now });
      while (d.pts.length > 2 && now - d.pts[0].t > 120) d.pts.shift();
      if (!d.moved && Math.hypot(e.clientX - d.x, e.clientY - d.y) > DRAG_MIN) {
        d.moved = true;
        const die = box.current?.querySelector('.die3d-scene')?.getBoundingClientRect();
        setHeld({ x: e.clientX + d.ox, y: e.clientY + d.oy, size: die?.width ?? 40 });
      }
      if (d.moved) {
        const a = d.pts[0];
        carry(e.clientX + d.ox, e.clientY + d.oy, (e.clientX - a.x) / Math.max(16, now - a.t));
      }
    },
    onPointerUp: (e: React.PointerEvent) => {
      const d = drag.current;
      if (!d || d.id !== e.pointerId) return;
      drag.current = null;
      if (!d.moved) return; // un toque: lo hace el clic
      const a = d.pts[0], b = d.pts[d.pts.length - 1];
      const dt = Math.max(16, b.t - a.t);
      let vx = (b.x - a.x) / dt, vy = (b.y - a.y) / dt;
      if (Math.hypot(vx, vy) < 0.05) { vx = (e.clientX - d.x) / 1500; vy = (e.clientY - d.y) / 1500; }
      const speed = Math.hypot(vx, vy) || 1;
      const power = Math.min(1, Math.max(0.08, speed / 2.2));
      lastThrow = { x: at.current.x, y: at.current.y, dx: vx / speed, dy: vy / speed, power, at: performance.now() };
      // Cuanto más fuerte, más rato ruedan antes de asentarse (y todo lo demás lo espera).
      setThrowExtra(Math.round(power * power * 1200));
      swallowClick.current = true;
      setTimeout(() => { swallowClick.current = false; }, 400);
      press?.();
      // Se quedan donde se soltaron hasta que empiece su vuelo; si no llega, vuelven a su sitio.
      setTimeout(() => setHeld(null), 1500);
    },
    onPointerCancel: () => { drag.current = null; setHeld(null); },
  };
  const click = () => {
    if (swallowClick.current) { swallowClick.current = false; return; }
    press?.();
  };
  return { held, heldEl, handlers, click, drop: () => setHeld(null) };
}

/** Los dos dados cogidos con la mano, fuera de su sitio: van donde vaya el puntero. */
function HeldDice({ rots, held, elRef }: { rots: [Rot, Rot]; held: { x: number; y: number; size: number }; elRef: React.MutableRefObject<HTMLDivElement | null> }) {
  const s = held.size * 1.15;
  return createPortal(
    <div ref={elRef} className="die3d-held" aria-hidden style={{ transform: `translate(${held.x}px, ${held.y}px) translate(-50%, -50%)` }}>
      {rots.map((r, i) => (
        <div key={i} className="die3d-scene" style={{ '--s': `${s}px`, transform: `rotate(${i ? 12 : -8}deg)` } as React.CSSProperties}>
          <div className="die3d" style={{ transform: `rotateX(${r[0]}deg) rotateY(${r[1]}deg)` }}>
            <Faces />
          </div>
        </div>
      ))}
    </div>,
    overlayRoot(),
  );
}

function Die({ value, seq, which, ms, tap, away }: { value: number | null; seq: number; which: number; ms: number; tap: boolean; away: boolean }) {
  const rot = rotFor(value);
  const scene = useRef<HTMLDivElement>(null);
  const sway = useRef<HTMLDivElement>(null);
  const last = useRef({ seq, rot });
  const [flight, setFlight] = useState<{ key: number; from: Rot; to: Rot; ms: number } | null>(null);
  useIdleTumble(sway, tap && !flight);
  // Una tirada nueva: sale volando una copia del dado; el de su sitio espera escondido.
  useLayoutEffect(() => {
    if (seq === last.current.seq) return;
    const from = last.current.rot;
    last.current = { seq, rot };
    if (ms > 0 && !reducedMotion() && scene.current && document.querySelector('.board-col')) setFlight({ key: seq, from, to: rot, ms });
  }, [seq]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className={`die3d-scene${flight || away ? ' away' : ''}${tap && !flight ? ' tap' : ''}`} ref={scene}>
      {flight && scene.current && (
        <FlyingCube key={flight.key} from={flight.from} to={flight.to} ms={flight.ms} which={which} origin={scene.current} onDone={() => setFlight(null)} />
      )}
      <div ref={sway} className="die3d-sway">
        <div className="die3d" style={{ transform: `rotateX(${rot[0]}deg) rotateY(${rot[1]}deg)` }}>
          <Faces />
        </div>
      </div>
    </div>
  );
}

/** Los dos dados. `onRoll`: te toca tirar (giran, laten y se tiran pulsándolos o lanzándolos). */
export function Dice3D({ roll, onRoll, label }: { roll: DiceRoll | null; onRoll?: () => void; label?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const grab = useThrowGesture(box, onRoll);
  // Al empezar el vuelo, los dados cogidos desaparecen (las copias que vuelan salen de ahí mismo).
  useEffect(() => { grab.drop(); }, [roll?.seq]); // eslint-disable-line react-hooks/exhaustive-deps
  const tap = !!onRoll;
  return (
    <div ref={box} className={`dice3d${tap ? ' ready' : ''}${grab.held ? ' grabbed' : ''}`}
      {...(tap ? {
        role: 'button', tabIndex: 0, title: label, 'aria-label': label, onClick: grab.click, ...grab.handlers,
        onKeyDown: (e: React.KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onRoll!(); } },
      } : {})}>
      <Die value={roll?.values[0] ?? null} seq={roll?.seq ?? 0} which={0} ms={roll?.ms ?? 0} tap={tap} away={!!grab.held} />
      <Die value={roll?.values[1] ?? null} seq={roll?.seq ?? 0} which={1} ms={roll?.ms ?? 0} tap={tap} away={!!grab.held} />
      {grab.held && <HeldDice rots={[rotFor(roll?.values[0] ?? null), rotFor(roll?.values[1] ?? null)]} held={grab.held} elRef={grab.heldEl} />}
    </div>
  );
}
