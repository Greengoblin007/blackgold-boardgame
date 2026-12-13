// Punteros, como en Hotel.
//
// - Tu puntero: el cursor del sistema cambiado por una flecha (y una manita sobre lo que se puede
//   pulsar) del color de tu ficha, con tu nombre debajo; un reloj de arena mientras no te toca.
// - El puntero de los rivales: cuando juega otra persona online o una IA, su jugada no se ve de
//   golpe. Su puntero, con su color y su nombre, va hasta los botones de su panel (que se ven tal
//   cual los ve él, solo para mirar) y los pulsa; solo entonces llega la jugada.

import { useEffect, useRef, useState } from 'react';
import { getBoard } from '../boards';
import { isRent, PLAYER_COLORS, type GameState } from '../engine/engine';
import { botNameIn } from '../engine/botNames';
import { CHANGE_PACE, GHOST_TAIL_MS, ghostPlan, isPayStep, type GhostStep } from '../engine/ghostPlan';
import { getLang } from './i18n';
import { ink } from './Landing';
import { overlayRoot } from './overlays';
import { setGhostPay } from './PayTray';
import { byHand } from './playMode';
import { reducedMotion, speedK } from './timing';

/**
 * Devuelve el estado que hay que pintar: retiene las jugadas rivales hasta que el puntero las
 * ha hecho, de una en una y esperando a que se asiente la anterior. Si se acumulan (pestaña en
 * segundo plano, reconexión…), se aplican sin puntero para no quedarse atrás.
 */
export function useGhostReplay(state: GameState, remote: (by: number) => boolean) {
  const [st, setSt] = useState({ seen: state, shown: state, queue: [] as GameState[] });
  let cur = st;
  if (st.seen !== state) {
    const tail = st.queue.length ? st.queue[st.queue.length - 1] : st.shown;
    if (state.seq === tail.seq) {
      cur = st.queue.length ? { seen: state, shown: st.shown, queue: [...st.queue.slice(0, -1), state] } : { seen: state, shown: state, queue: [] };
    } else if (!st.queue.length && !wantsGhost(st.shown, state, remote)) {
      cur = { seen: state, shown: state, queue: [] };
    } else {
      cur = { seen: state, shown: st.shown, queue: [...st.queue, state] };
    }
    setSt(cur);
  }
  return { shown: cur.shown, cur, setSt, remote };
}

type Replay = ReturnType<typeof useGhostReplay>;

/** Hace las jugadas retenidas, cuando lo que se ve ya se ha asentado (`settling`: aún se anima). */
export function useGhostRunner({ cur, setSt, remote }: Replay, settling: boolean, scale: number) {
  const busy = useRef(false);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (busy.current || settling || !cur.queue.length) return;
    // Atrasado: todo menos la última se aplica de golpe.
    if (cur.queue.length > 2) {
      setSt((s) => ({ ...s, shown: s.queue[s.queue.length - 2], queue: s.queue.slice(-1) }));
      return;
    }
    const next = cur.queue[0];
    const release = () => {
      busy.current = false;
      setSt((s) => (s.queue[0] === next ? { ...s, shown: next, queue: s.queue.slice(1) } : s));
      setTick((n) => n + 1);
    };
    if (!wantsGhost(cur.shown, next, remote)) return release();
    busy.current = true;
    const { by, action } = next.last!;
    const prev = cur.shown;
    const lang = getLang();
    const nameOf = (i: number) => botNameIn(prev.players[i].name, lang);
    const color = PLAYER_COLORS[prev.players[by].color];
    // (En modo dinámico, sin bandeja: solo los botones.)
    const steps = ghostPlan(action, scale).filter((st) => byHand() || !isPayStep(st));
    const retire = action.t === 'endTurn' || action.t === 'pass';
    void (async () => {
      // Dar el cambio, a buen paso: es un trámite y la partida espera (como en Hotel).
      pace = action.t === 'giveChange' ? CHANGE_PACE : 1;
      // Pagar a mano (como en Hotel): se abre su bandeja (de solo mirar), con su cartera y vacía;
      // su puntero entrega los billetes uno a uno y pulsa PAGAR. Luego se cierra.
      const cut = steps.findIndex(isPayStep);
      const cost = cut >= 0 ? payCost(prev, by) : null;
      // (Lo de antes de la bandeja, como Pagar en una deuda, primero.)
      if (cost && cut > 0) await playGhost(steps.slice(0, cut), by, color, nameOf(by), false);
      if (cost) {
        setGhostPay({
          key: `ghost-${next.seq}`, kind: cost.kind, amount: cost.amount, to: cost.to === null ? null : nameOf(cost.to),
          wallet: prev.players[by].notes, pay: () => {}, spectate: true, by: nameOf(by),
          players: prev.players.map((q, i) => ({ name: nameOf(i), color: PLAYER_COLORS[q.color] })), color,
        });
        await sleep(450); // (que se vea abrirse antes de que llegue el puntero)
      }
      await playGhost(cost ? steps.slice(Math.max(cut, 0)) : steps, by, color, nameOf(by), retire);
      if (cost) {
        await sleep(250);
        setGhostPay(null);
      }
      pace = 1;
      release();
    })();
  }, [cur.queue, cur.shown, settling, tick]); // eslint-disable-line react-hooks/exhaustive-deps
}

/** Lo que paga `by` con la bandeja, en el estado de antes: cuánto, a quién (null: la banca) y qué es. */
function payCost(G: GameState, by: number): { amount: number; to: number | null; kind: 'rent' | 'pay' | 'change' } | null {
  const ph = G.phase;
  if (ph.t === 'debt' && ph.debts[0].debtor === by && ph.debts[0].items.length === 1) {
    const to = ph.debts[0].items[0].to;
    return { amount: ph.debts[0].items[0].amount, to: typeof to === 'number' ? to : null, kind: isRent(G, getBoard(G.board), by, to) ? 'rent' : 'pay' };
  }
  if (ph.t === 'change' && ph.by === by) return { amount: ph.amount, to: ph.to, kind: 'change' };
  if (ph.t === 'pay' && ph.debt.debtor === by) {
    const to = ph.debt.items[0].to;
    return { amount: ph.debt.items[0].amount, to: typeof to === 'number' ? to : null, kind: isRent(G, getBoard(G.board), by, to) ? 'rent' : 'pay' };
  }
  return null;
}

function wantsGhost(prev: GameState, next: GameState, remote: (by: number) => boolean) {
  if (!next.last || next.seq !== prev.seq + 1 || !remote(next.last.by)) return false;
  if (typeof document !== 'undefined' && document.hidden) return false;
  if (reducedMotion()) return false;
  const steps = ghostPlan(next.last.action);
  // Los billetes, uno a uno, solo en modo pausado (en dinámico, el pago va al momento).
  if (steps.some(isPayStep) && !byHand()) return steps.some((s) => !isPayStep(s));
  return steps.length > 0;
}

// --- El puntero --------------------------------------------------------------

/** Ritmo del puntero: 1, el normal; menos, más deprisa (el cambio, para no frenar la partida). */
let pace = 1;
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms * speedK() * pace));
let layer: HTMLDivElement | null = null;
let cursor: { x: number; y: number; by: number } | null = null;
let fade: ReturnType<typeof setTimeout> | undefined;
const lastPos = new Map<number, { x: number; y: number }>();

const cardOf = (by: number) => document.querySelector(`.player-card[data-payee="${by}"]`);

/** Capa del puntero de los rivales (una por pantalla de partida). */
export function GhostLayer() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    layer = ref.current;
    return () => {
      if (layer === ref.current) layer = null;
      cursor = null;
      lastPos.clear();
      setGhostPay(null);
    };
  }, []);
  return (
    <div ref={ref} className="ghost-cursor" aria-hidden>
      <svg viewBox="0 0 24 24" width="26" height="26" overflow="visible">
        <path className="ghost-arrow" d={ARROW} fill="var(--gc)" stroke="#fff" strokeWidth="1.7" strokeLinejoin="round" />
        {/* Sobre lo que va a pulsar, manita (con la punta del dedo donde la de la flecha). */}
        <path className="ghost-hand" d={HAND} transform="translate(-7.6 1)" fill="var(--gc)" stroke="#fff" strokeWidth="1.7" strokeLinejoin="round" />
      </svg>
      <span className="ghost-name" />
    </div>
  );
}

/** Lo que pulsa el puntero: el primero que se ve, fuera del tablero decorativo del fondo (que
 *  tiene las mismas casillas: si no, el puntero «pulsaba» la de detrás y no se abría la ficha). */
function findTarget(selector: string): Element | null {
  return [...document.querySelectorAll(selector)].find((e) => !e.closest('.landing-bg') && e.getBoundingClientRect().width > 0) ?? null;
}

function centre(el: Element, jitter = 0.22) {
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width * (0.5 + (Math.random() - 0.5) * jitter), y: r.top + r.height * (0.5 + (Math.random() - 0.5) * jitter) };
}

function place(x: number, y: number) {
  if (!layer) return;
  layer.style.transform = `translate(${x}px, ${y}px)`;
  if (cursor) {
    cursor.x = x;
    cursor.y = y;
  }
}

const rand = (a: number, b: number) => a + Math.random() * (b - a);
const frame = () => new Promise<number>((r) => requestAnimationFrame(r));
const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

/** Cada jugada del puntero tiene su número: si empieza otra, la anterior deja de moverlo. */
let runId = 0;

/**
 * Lleva el puntero hasta `to` como una mano: en curva (no en línea recta), arrancando y
 * frenando suave, más rato cuanto más lejos, pasándose un poco del sitio y corrigiendo.
 */
async function glide(to: { x: number; y: number }, run = runId, quick = false) {
  if (!cursor) return;
  const from = { x: cursor.x, y: cursor.y };
  const dx = to.x - from.x, dy = to.y - from.y;
  const dist = Math.hypot(dx, dy);
  if (dist < 3) return;
  // Ley de Fitts a ojo: lo cercano es rápido, lo lejano tarda casi un segundo y medio.
  // (De un billete al siguiente, en la misma bandeja: más ligero.)
  const ms = (quick ? Math.min(650, Math.max(220, 160 + dist * 0.8)) : Math.min(1400, Math.max(520, 380 + dist * 1.15))) * rand(0.9, 1.15) * speedK() * pace;
  const bend = rand(0.08, 0.22) * (Math.random() < 0.5 ? -1 : 1);
  const c = { x: from.x + dx * 0.5 - dy * bend, y: from.y + dy * 0.5 + dx * bend };
  const over = dist > 80 ? Math.min(14, dist * 0.04) : 0;
  const end = { x: to.x + (dx / dist) * over, y: to.y + (dy / dist) * over };
  const t0 = await frame();
  for (let now = t0; now - t0 < ms; now = await frame()) {
    if (run !== runId) return;
    const t = easeInOut((now - t0) / ms);
    const u = 1 - t;
    place(u * u * from.x + 2 * u * t * c.x + t * t * end.x, u * u * from.y + 2 * u * t * c.y + t * t * end.y);
  }
  place(end.x, end.y);
  if (over) {
    const t1 = await frame();
    const back = rand(140, 220);
    for (let now = t1; now - t1 < back; now = await frame()) {
      const t = easeInOut((now - t1) / back);
      place(end.x + (to.x - end.x) * t, end.y + (to.y - end.y) * t);
    }
  }
  place(to.x, to.y);
}

/**
 * El rival hace su jugada con el puntero. Termina siempre (aunque falte algún botón). Con
 * `retire` (la jugada acaba su turno), después se aparta hasta su ficha y se desvanece.
 */
async function playGhost(steps: GhostStep[], by: number, color: string, name: string, retire = false) {
  const el = layer;
  if (!el || !steps.length) return;
  clearTimeout(fade);
  const run = ++runId;
  el.style.setProperty('--gc', color);
  el.style.setProperty('--gc-ink', ink(color));
  el.querySelector('.ghost-name')!.textContent = name;
  // Sale de donde lo dejó ese jugador, o de su ficha.
  if (!cursor || cursor.by !== by || !el.classList.contains('on')) {
    const card = cardOf(by);
    const from = lastPos.get(by) ?? (card ? centre(card, 0) : { x: innerWidth / 2, y: innerHeight / 2 });
    cursor = { ...from, by };
    place(from.x, from.y);
    void el.offsetWidth;
    el.classList.add('on');
    await sleep(rand(250, 450));
  }
  for (const step of steps) {
    // (La ficha de una casilla tarda un instante en abrirse.)
    let target = findTarget(step.target);
    if (!target) { await sleep(200); target = findTarget(step.target); }
    const r = target?.getBoundingClientRect();
    if (!target || !r || r.width === 0) {
      if (import.meta.env.DEV) console.warn('[ghost] no está', step.target);
      await sleep(150);
      continue;
    }
    const to = centre(target);
    if (!step.quick) el.classList.remove('hand');
    await glide(to, run, step.quick);
    el.classList.add('hand');
    // Un instante sobre el botón antes de pulsar, como quien se asegura (un billete tras otro, menos).
    await sleep(step.quick ? rand(70, 150) : rand(180, 380));
    await press(target, to);
    if (step.type !== undefined && target instanceof HTMLInputElement) await typeInto(target, step.type);
    await sleep(step.quick ? rand(40, 100) : rand(150, 300));
  }
  el.classList.remove('hand');
  lastPos.set(by, { x: cursor!.x, y: cursor!.y });
  await sleep(GHOST_TAIL_MS);
  if (!retire) {
    fade = setTimeout(() => el.classList.remove('on'), 1600);
    return;
  }
  // Se aparta a su ficha sin hacer esperar a la jugada (que ya puede verse).
  void (async () => {
    const card = cardOf(by);
    if (card && run === runId) {
      await sleep(rand(120, 260));
      await glide(centre(card, 0.5), run);
    }
    if (run !== runId) return;
    lastPos.set(by, { x: cursor!.x, y: cursor!.y });
    fade = setTimeout(() => el.classList.remove('on'), 350);
  })();
}

/**
 * Un rival (la IA) recoge con su puntero lo que le paga la banca, como haces tú: va hasta los
 * billetes que esperan sobre ella (`selector`) y los pulsa. Devuelve false si no hay puntero
 * (sin capa o con movimiento reducido): entonces se recogen solos.
 */
export async function ghostCollect(by: number, color: string, name: string, selector: string): Promise<boolean> {
  if (!layer || reducedMotion() || !findTarget(selector)) return false;
  await playGhost([{ target: selector }], by, color, name, true);
  return true;
}

/** Onda de color que se expande donde se hace clic. */
function ring(x: number, y: number, color: string) {
  const r = document.createElement('i');
  r.className = 'ghost-ring';
  r.style.left = `${x}px`;
  r.style.top = `${y}px`;
  r.style.setProperty('--gc', color);
  overlayRoot().appendChild(r);
  setTimeout(() => r.remove(), 600);
}

/** Pulsa: el puntero se hunde, sale una onda y el elemento recibe el clic de verdad. */
async function press(target: Element, at: { x: number; y: number }) {
  const el = layer!;
  el.classList.add('down');
  target.classList.add('ghost-hit');
  ring(at.x, at.y, el.style.getPropertyValue('--gc'));
  await sleep(140);
  // El clic llega al botón (abre la ficha de una casilla, escribe la puja…). La jugada en sí no
  // se manda: el panel del rival es solo de mirar.
  target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window, clientX: at.x, clientY: at.y }));
  el.classList.remove('down');
  setTimeout(() => target.classList.remove('ghost-hit'), 180);
  await sleep(200);
}

async function typeInto(input: HTMLInputElement, text: string) {
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  set.call(input, '');
  input.dispatchEvent(new Event('input', { bubbles: true }));
  for (let i = 1; i <= text.length; i++) {
    await sleep(rand(110, 210));
    set.call(input, text.slice(0, i));
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }
  await sleep(150);
}

// --- Tu propio puntero ---------------------------------------------------------

const ARROW = 'M3 2 L3 19 L7.6 14.8 L10.6 21.6 L13.7 20.2 L10.8 13.6 L17 13.4 Z';

// Manita (sobre lo que se puede pulsar): el índice arriba; la punta del dedo es el clic.
const HAND = 'M9 2.6c0-.9.7-1.6 1.6-1.6s1.6.7 1.6 1.6V9.5h.4V8.3c0-.9.7-1.6 1.6-1.6s1.6.7 1.6 1.6v1.9h.3V9.4c0-.9.7-1.5 1.5-1.5s1.5.6 1.5 1.5v1.5h.2c0-.8.6-1.3 1.3-1.3.8 0 1.4.6 1.4 1.4V16c0 3.6-2.8 6.6-6.4 6.6h-1.7c-2 0-3.7-.9-4.9-2.5l-3.6-4.9c-.5-.7-.4-1.7.3-2.2.7-.5 1.7-.4 2.2.3L9 15.6Z';

const cursorUrl = (path: string, color: string, hot: string, fallback: string) => {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="26" height="26" viewBox="0 0 24 24"><path d="${path}" fill="${color}" stroke="#fff" stroke-width="1.7" stroke-linejoin="round"/></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}") ${hot}, ${fallback}`;
};

/** El cursor del sistema, cambiado por la flecha de los rivales en tu color (y la manita). */
export function cursorCss(color: string) {
  return { arrow: cursorUrl(ARROW, color, '3 2', 'auto'), hand: cursorUrl(HAND, color, '11 1', 'pointer') };
}

/**
 * Tu nombre bajo tu puntero, como el de los rivales. (La flecha es el cursor de verdad,
 * cambiado por CSS: así no va con retraso; solo la etiqueta sigue al ratón.) Solo con ratón.
 * `waiting`: no te toca jugar (reloj de arena delante de tu nombre). `out`: te has arruinado.
 */
export function OwnCursor({ color, name, waiting = false, out = false }: { color: string; name: string; waiting?: boolean; out?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const move = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return el.classList.remove('on');
      el.style.transform = `translate(${e.clientX}px, ${e.clientY}px)`;
      el.classList.add('on');
    };
    const leave = () => el.classList.remove('on');
    // Al hacer clic, la misma onda de tu color que sale con los clics de los rivales.
    const down = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse' || e.button !== 0) return;
      ring(e.clientX, e.clientY, el.style.getPropertyValue('--gc'));
    };
    window.addEventListener('pointermove', move, { passive: true });
    window.addEventListener('pointerdown', down, { passive: true });
    document.documentElement.addEventListener('pointerleave', leave);
    window.addEventListener('blur', leave);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerdown', down);
      document.documentElement.removeEventListener('pointerleave', leave);
      window.removeEventListener('blur', leave);
    };
  }, []);
  return (
    <div ref={ref} className="ghost-cursor own" aria-hidden style={{ '--gc': color, '--gc-ink': ink(color) } as React.CSSProperties}>
      <span className={`ghost-name${waiting && !out ? ' waiting' : ''}${out ? ' out' : ''}`}>{name}</span>
    </div>
  );
}
