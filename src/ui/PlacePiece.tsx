// Colocar a mano la casa o el hotel recién construido (modo pausado, como en Hotel): la pieza
// sale de la banca y la llevas tú a su calle, arrastrándola o pulsando la calle que late. Si te
// quedas un rato sin hacerlo, se coloca sola.

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { overlayRoot } from './overlays';
import { HotelIcon, HouseIcon } from './Buildings';
import { speedK } from './timing';
import { sfx } from './sound';

/** Si pasa este tiempo sin colocarla, se coloca sola. */
const AUTO_MS = 8_000;

export interface Placing {
  key: string;
  sq: number;
  hotel: boolean;
  label: string;
}

/** La pieza flotante, encima de la banca. `done` la deja en la calle (ya se ve en el tablero). */
export function PlacePiece({ p, done }: { p: Placing; done: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const drag = useRef<{ dx: number; dy: number; moved: boolean } | null>(null);
  const finished = useRef(false);
  const target = () => document.querySelector<HTMLElement>(`.board-col [data-ghost="sq-${p.sq}"]`);

  // Sale de la banca (de su montón de casas y hoteles).
  useLayoutEffect(() => {
    const r = document.querySelector('.board-col .bank-stock')?.getBoundingClientRect();
    setPos(r ? { x: r.left + r.width / 2, y: r.top - 18 } : { x: innerWidth / 2, y: innerHeight / 2 });
  }, []);

  /** Vuela a la calle y allí se queda. */
  const fly = () => {
    if (finished.current) return;
    finished.current = true;
    const el = ref.current, r = target()?.querySelector('.band')?.getBoundingClientRect() ?? target()?.getBoundingClientRect();
    if (!el || !r) return done();
    const ms = 420 * speedK();
    el.style.transition = `left ${ms}ms cubic-bezier(.3,.7,.3,1), top ${ms}ms cubic-bezier(.3,.7,.3,1), transform ${ms}ms`;
    el.style.left = `${r.left + r.width / 2}px`;
    el.style.top = `${r.top + r.height / 2}px`;
    el.style.transform = 'translate(-50%, -50%) scale(.55)';
    setTimeout(() => { sfx.build(); done(); }, ms);
  };

  useEffect(() => {
    const t = setTimeout(fly, AUTO_MS);
    // También vale pulsar la calle que late.
    const onClick = (e: MouseEvent) => {
      if (target()?.contains(e.target as Node)) { e.stopPropagation(); e.preventDefault(); fly(); }
    };
    document.addEventListener('click', onClick, true);
    return () => { clearTimeout(t); document.removeEventListener('click', onClick, true); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const down = (e: React.PointerEvent) => {
    if (finished.current || !pos) return;
    (e.target as Element).setPointerCapture?.(e.pointerId);
    drag.current = { dx: e.clientX - pos.x, dy: e.clientY - pos.y, moved: false };
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    d.moved = true;
    setPos({ x: e.clientX - d.dx, y: e.clientY - d.dy });
    target()?.classList.toggle('place-hover', !!hit(e));
  };
  const hit = (e: React.PointerEvent) => {
    const r = target()?.getBoundingClientRect();
    return r && e.clientX >= r.left - 8 && e.clientX <= r.right + 8 && e.clientY >= r.top - 8 && e.clientY <= r.bottom + 8;
  };
  const up = (e: React.PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    target()?.classList.remove('place-hover');
    if (!d) return;
    // Soltada sobre su calle (o pulsada sin arrastrar): a su sitio. Si no, vuelve a la banca.
    if (!d.moved || hit(e)) return fly();
    const r = document.querySelector('.board-col .bank-stock')?.getBoundingClientRect();
    if (r) setPos({ x: r.left + r.width / 2, y: r.top - 18 });
  };

  if (!pos) return null;
  return createPortal(
    <div ref={ref} className={`place-piece${p.hotel ? ' hotel' : ''}`} style={{ left: pos.x, top: pos.y }}
      onPointerDown={down} onPointerMove={move} onPointerUp={up} role="button" aria-label={p.label} title={p.label}>
      {p.hotel ? <HotelIcon /> : <HouseIcon />}
      <span className="place-tip">{p.label}</span>
      <span className="place-timer" style={{ animationDuration: `${AUTO_MS}ms` }} aria-hidden />
    </div>,
    overlayRoot(),
  );
}
