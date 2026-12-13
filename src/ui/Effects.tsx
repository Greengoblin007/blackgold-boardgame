// Lo que se superpone a la partida: billetes que vuelan, rótulos («¡Tu turno!») y cifras que cuentan.

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { overlayRoot } from './overlays';
import type { Board } from '../boards/types';
import { PLAYER_COLORS, type GameState, type Payee } from '../engine/engine';
import { money } from './format';
import { useLang } from './i18n';
import { Fan } from './Banknotes';
import { sfx } from './sound';
import type { Flight, Stamp } from './useAnimation';

/** Dónde está en pantalla un jugador (sus billetes, en su ficha) o el banco (el centro del tablero). */
function anchor(p: Payee): DOMRect | null {
  if (typeof p === 'number') {
    const card = document.querySelector(`[data-payee="${p}"]`);
    return (card?.querySelector('.banknotes') ?? card)?.getBoundingClientRect() ?? null;
  }
  // El bote (si está esa regla) tiene su sitio junto a la banca; si no se ve, la banca.
  const spot = (p === 'pot' && document.querySelector('[data-payee="pot"]')) || document.querySelector('[data-payee="bank"] .bank-notes') || document.querySelector('[data-payee="bank"]');
  return spot?.getBoundingClientRect() ?? null;
}

function Bill({ f, B }: { f: Flight; B: Board }) {
  const ref = useRef<HTMLDivElement>(null);
  const { lang } = useLang();
  useLayoutEffect(() => {
    const a = anchor(f.from);
    const b = anchor(f.to);
    const el = ref.current;
    if (!a || !b || !el) return;
    const x0 = a.left + a.width / 2, y0 = a.top + a.height / 2;
    const x1 = b.left + b.width / 2, y1 = b.top + b.height / 2;
    // Un arco: sube por encima de la recta entre los dos puntos (y se abre hacia el tablero
    // cuando va de una ficha a otra de la misma columna), como en Hotel.
    const sideways = Math.abs(x0 - x1) < 100 ? 150 : 0;
    const mx = (x0 + x1) / 2 - sideways;
    const my = Math.max(40, Math.min(y0, y1) - 70 + (sideways ? 70 : 0));
    el.animate(
      [
        { transform: `translate(${x0}px, ${y0}px) translate(-50%, -50%) scale(0.5) rotate(-8deg)`, opacity: 0 },
        { transform: `translate(${x0}px, ${y0}px) translate(-50%, -50%) scale(1) rotate(-4deg)`, opacity: 1, offset: 0.12 },
        { transform: `translate(${mx}px, ${my}px) translate(-50%, -50%) scale(1.15) rotate(6deg)`, opacity: 1, offset: 0.55 },
        { transform: `translate(${x1}px, ${y1}px) translate(-50%, -50%) scale(0.85) rotate(0deg)`, opacity: 1, offset: 0.9 },
        { transform: `translate(${x1}px, ${y1}px) translate(-50%, -50%) scale(0.6) rotate(0deg)`, opacity: 0 },
      ],
      { duration: f.ms, easing: 'cubic-bezier(0.35, 0, 0.25, 1)', fill: 'forwards' },
    );
  }, [f]);
  return (
    <div className="money-fly" ref={ref}>
      <Fan notes={f.notes} B={B} />
      <span className={f.change ? 'change' : ''}>{f.change ? '↩ ' : ''}{money(B, f.amount, lang)}</span>
    </div>
  );
}

export function MoneyFlights({ flights, B }: { flights: Flight[]; B: Board }) {
  return createPortal(
    <div className="flights">
      {flights.map((f) => <Bill key={f.id} f={f} B={B} />)}
    </div>,
    overlayRoot(),
  );
}

/** Rótulo que se estampa en el centro de la pantalla. */
export function Stamps({ stamps, G, me }: { stamps: Stamp[]; G: GameState; me: number | null }) {
  const { t } = useLang();
  // Solo el más nuevo, y nunca uno anterior al último que ya salió (no se repite un rótulo).
  const newest = useRef(0);
  const last = stamps.at(-1);
  if (last && last.id > newest.current) newest.current = last.id;
  const s = last && last.id === newest.current ? last : undefined;
  useEffect(() => {
    if (s?.kind === 'turn') sfx.yourTurn();
    else if (s?.kind === 'jail') sfx.stampBad();
    else if (s?.kind === 'bankrupt') sfx.ruined();
    else if (s?.kind === 'event') (s.good ? sfx.stampGood : sfx.stampBad)();
  }, [s?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!s) return null;
  const pl = G.players[s.player];
  const text =
    s.kind === 'turn' ? (me === null ? t('stampTurnOf', { pl: pl.name }) : t('stampYourTurn'))
    : s.kind === 'jail' ? t('stampJail')
    : s.kind === 'bankrupt' ? t('stampBankrupt', { pl: pl.name })
    : s.kind === 'event' ? t(s.text!)
    : t('winner', { pl: pl.name });
  return createPortal(
    <div className={`stamp stamp-${s.kind}${s.kind === 'event' ? (s.good ? ' good' : ' bad') : ''}`} key={s.id} style={{ ['--c' as string]: PLAYER_COLORS[pl.color], ...stampPose(s.id) }}>
      <span>{text}</span>
    </div>,
    overlayRoot(),
  );
}

/** Una cifra que, al cambiar, cuenta hasta el valor nuevo. */
export function CountUp({ value, format }: { value: number; format: (n: number) => string }) {
  const [shown, setShown] = useState(value);
  const from = useRef(value);
  const [dir, setDir] = useState<'' | 'up' | 'down'>('');
  useEffect(() => {
    const start = performance.now();
    const a = from.current;
    if (a === value) return;
    setDir(value > a ? 'up' : 'down');
    const dur = 600;
    let raf = 0;
    const tick = (now: number) => {
      const k = Math.min(1, (now - start) / dur);
      const v = Math.round(a + (value - a) * (1 - (1 - k) ** 3));
      setShown(v);
      from.current = v;
      if (k < 1) raf = requestAnimationFrame(tick);
      else setTimeout(() => setDir(''), 400);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value]);
  return <span className={`count ${dir}`}>{format(shown)}</span>;
}

/** Cada rótulo, distinto (como en Hotel): inclinado a un lado o al otro, entre 2° y 7°, y un poco
 *  descentrado. Sale del id, así no cambia al volver a pintarse. */
const poses = new Map<number, Record<string, string>>();
function stampPose(id: number) {
  let p = poses.get(id);
  if (!p) {
    const side = Math.random() < 0.5 ? -1 : 1;
    const off = (a: number) => ((Math.random() * 2 - 1) * a).toFixed(2);
    p = { '--t': `${(side * (2 + Math.random() * 5)).toFixed(1)}deg`, '--dx': `${off(3)}vw`, '--dy': `${off(5)}vh` };
    poses.set(id, p);
    if (poses.size > 20) poses.delete(poses.keys().next().value!);
  }
  return p;
}
