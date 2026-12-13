// Los mazos de tarjetas en el centro del tablero (uno por mazo de la edición: Marea y Cofradía
// en Puerto Albar) y la tarjeta robada: sale de su mazo, se da la vuelta mientras crece para
// leerla, se queda a la vista y luego vuelve al fondo del mazo o, si se la queda el jugador
// (salir del calabozo), vuela a su ficha.

import { useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { overlayRoot } from './overlays';
import type { Board } from '../boards/types';
import type { GameState } from '../engine/engine';
import { cardText } from './format';
import { useLang } from './i18n';
import { speedK } from './timing';
import type { CardShow } from './useAnimation';

/** Color del reverso de cada mazo (por su orden en el tablero). */
const DECK_COLORS = ['#2f8fb0', '#d98a2b', '#7a5bb8', '#3a9a5b'];
/** Color de cada mazo: el de su dorso, y el de la «?» de sus casillas en el tablero. */
export const deckColor = (B: Board, deck: string) => DECK_COLORS[Object.keys(B.layout.decks).indexOf(deck) % DECK_COLORS.length];
const deckOf = (B: Board, card: string) => Object.entries(B.layout.decks).find(([, cs]) => cs.some((c) => c.id === card))?.[0] ?? '';

/** Tamaño del nombre del mazo en el dorso: el de siempre, o más pequeño si es largo y no cabría
 *  («Prospección», «Exploration»…). Bungee es ancha: unas 0,8 em por letra con su espaciado. */
const labelEm = (name: string, base: number) => Math.min(base, (base * 7.2) / Math.max(1, name.length * 0.82 + 0.6));

/** Los montones de tarjetas boca abajo, con cuántas quedan. */
/** Los mazos del centro. Con `onDraw`, el de la tarjeta por robar late y se roba pulsándolo. */
export function Decks({ G, B, onDraw }: { G: GameState; B: Board; onDraw?: () => void }) {
  return (
    <div className="decks">
      {Object.keys(B.layout.decks).map((deck) => {
        const n = G.decks[deck]?.length ?? 0;
        const due = G.phase.t === 'draw' && G.phase.deck === deck;
        const click = due && onDraw;
        return (
          <div key={deck} className={`deck-stack${due ? ' due' : ''}${click ? ' can' : ''}`} data-deck={deck} data-ghost={due ? 'draw' : undefined}
            role={click ? 'button' : undefined} tabIndex={click ? 0 : undefined} onClick={click ? onDraw : undefined}
            onKeyDown={click ? (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onDraw!(); } } : undefined}
            style={{ '--dc': deckColor(B, deck) } as React.CSSProperties} title={`${B.deckNames[deck]} · ${n}`}>
            {Array.from({ length: Math.min(5, Math.ceil(n / 3)) }, (_, i) => (
              <span key={i} className="card-back" style={{ transform: `translate(${-i * 0.12}em, ${-i * 0.12}em)` }} />
            ))}
            <span className="card-back deck-top" style={{ transform: `translate(${-Math.min(5, Math.ceil(n / 3)) * 0.12}em, ${-Math.min(5, Math.ceil(n / 3)) * 0.12}em)` }}>
              <b style={{ fontSize: `${labelEm(B.deckNames[deck], 0.8)}em` }}>{B.deckNames[deck]}</b>
              <i>?</i>
            </span>
          </div>
        );
      })}
    </div>
  );
}

function Reveal({ show, B, G }: { show: CardShow; B: Board; G: GameState }) {
  const { lang } = useLang();
  const ref = useRef<HTMLDivElement>(null);
  const deck = deckOf(B, show.card);
  const keep = B.cards[show.card]?.effect.type === 'getOutOfJail';
  useLayoutEffect(() => {
    const el = ref.current;
    const top = document.querySelector<HTMLElement>(`.board-col [data-deck="${deck}"] .deck-top`);
    const from = top?.getBoundingClientRect();
    const board = document.querySelector('.board-col .center')?.getBoundingClientRect();
    if (!el || !top || !from || !board) return;
    // A dónde va al final: a la ficha del jugador (si se la queda) o de vuelta a su mazo.
    const dest = keep ? document.querySelector(`[data-payee="${show.player}"]`)?.getBoundingClientRect() : from;
    const out = 700 * speedK();
    const T = show.ms + out;
    // Su tamaño de verdad: el mazo está girado 45°, y la caja que lo rodea es casi cuadrada
    // (por eso la tarjeta salía cuadrada). Ancho y alto sin girar, a la escala del tablero.
    const k = from.width / ((top.offsetWidth + top.offsetHeight) * Math.SQRT1_2);
    const w = top.offsetWidth * k, h = top.offsetHeight * k;
    const at = (r: DOMRect) => [r.left + r.width / 2 - w / 2, r.top + r.height / 2 - h / 2];
    const [x0, y0] = at(from);
    const [x1, y1] = at(board);
    const [x2, y2] = dest ? at(dest) : [x0, y0];
    // Para leerla, casi tan ancha como el centro del tablero (sin pasarse).
    const big = Math.min(3.2, (board.width * 0.62) / w);
    el.style.width = `${w}px`;
    el.style.height = `${h}px`;
    // Se levanta boca abajo, gira despacio (se ven el dorso y luego la cara) y crece en el centro.
    // (Con su propia perspectiva, centrada en la tarjeta: con la de la pantalla, vista de lado,
    // se ponía de canto antes o después de los 90° y se colaba el dorso del revés un instante.)
    const mid = (f: number) => [x0 + (x1 - x0) * f, y0 + (y1 - y0) * f - h * 1.2 * Math.sin(Math.PI * f)];
    const [xa, ya] = mid(0.3), [xb, yb] = mid(0.6), [xc, yc] = mid(0.85);
    const sc = (f: number) => 1 + (big - 1) * f;
    // Sale del mazo (girado en el tablero) con su mismo ángulo, y vuelve a él igual. Boca abajo
    // (rotateY 180°) el giro en el plano se ve al revés: por eso el signo cambiado.
    const m = new DOMMatrix(getComputedStyle(top.parentElement!).transform);
    const deckDeg = (Math.atan2(m.b, m.a) * 180) / Math.PI;
    const z0 = -deckDeg;
    const anim = el.animate(
      [
        { transform: `translate(${x0}px, ${y0}px) perspective(1000px) rotateY(180deg) rotateZ(${z0}deg) scale(1)`, offset: 0 },
        { transform: `translate(${xa}px, ${ya}px) perspective(1000px) rotateY(160deg) rotateZ(${z0 * 0.5 - 4}deg) scale(${sc(0.3)})`, offset: (0.08 * show.ms) / T },
        { transform: `translate(${xb}px, ${yb}px) perspective(1000px) rotateY(90deg) rotateZ(-7deg) scale(${sc(0.6)})`, offset: (0.17 * show.ms) / T },
        { transform: `translate(${xc}px, ${yc}px) perspective(1000px) rotateY(25deg) rotateZ(-3deg) scale(${sc(0.85)})`, offset: (0.24 * show.ms) / T },
        { transform: `translate(${x1}px, ${y1}px) perspective(1000px) rotateY(0deg) rotateZ(0deg) scale(${big})`, offset: (0.3 * show.ms) / T },
        { transform: `translate(${x1}px, ${y1}px) perspective(1000px) rotateY(0deg) rotateZ(0deg) scale(${big})`, offset: show.ms / T },
        // De vuelta al mazo se da la vuelta otra vez (a mitad de camino, de canto).
        ...(keep ? [] : [{ transform: `translate(${(x1 + x2) / 2}px, ${(y1 + y2) / 2 - h}px) perspective(1000px) rotateY(90deg) rotateZ(${z0 * 0.5 + 5}deg) scale(${sc(0.5)})`, offset: (show.ms + out * 0.5) / T }]),
        keep
          ? { transform: `translate(${x2}px, ${y2}px) perspective(1000px) rotateY(0deg) rotateZ(0deg) scale(0.6)`, opacity: 0.2, offset: 1 }
          : { transform: `translate(${x2}px, ${y2}px) perspective(1000px) rotateY(180deg) rotateZ(${z0}deg) scale(1)`, opacity: 1, offset: 1 },
      ],
      { duration: T, easing: 'ease-in-out', fill: 'forwards' },
    );
    // Qué cara se ve (con la misma curva que el giro, para que cambie justo de canto): el dorso
    // hasta que se pone de canto (90°), la cara después, y al volver al
    // mazo otra vez el dorso. Se hace a mano (no con backface-visibility, que Chrome no siempre
    // respetaba: la tarjeta salía en espejo, sin enseñar nunca el dorso).
    const turnUp = (0.17 * show.ms) / T;
    const turnDown = keep ? 1 : (show.ms + out * 0.5) / T;
    const faces = (visible: (up: boolean) => number) => [
      { opacity: visible(false), offset: 0 }, { opacity: visible(false), offset: turnUp },
      { opacity: visible(true), offset: turnUp }, { opacity: visible(true), offset: turnDown },
      { opacity: visible(false), offset: turnDown }, { opacity: visible(false), offset: 1 },
    ];
    const [front, back] = [el.firstElementChild as HTMLElement, el.lastElementChild as HTMLElement];
    const fa = front.animate(faces((up) => (up ? 1 : 0)), { duration: T, easing: 'ease-in-out', fill: 'forwards' });
    const ba = back.animate(faces((up) => (up ? 0 : 1)), { duration: T, easing: 'ease-in-out', fill: 'forwards' });
    // Al acabar, ya está en su mazo (o en la ficha de quien se la queda): no se queda encima.
    anim.onfinish = () => { el.style.visibility = 'hidden'; };
    return () => { anim.cancel(); fa.cancel(); ba.cancel(); };
  }, [show.id]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="card-reveal" ref={ref} style={{ '--dc': deckColor(B, deck) } as React.CSSProperties}>
      <div className="card-face card-front">
        <b>{B.deckNames[deck]}</b>
        <span>{cardText(B, show.card, lang)}</span>
        {keep && <small>🗝 {G.players[show.player]?.name}</small>}
      </div>
      <div className="card-face card-back-face">
        <b style={{ fontSize: `${labelEm(B.deckNames[deck], 1)}em` }}>{B.deckNames[deck]}</b>
        <i>?</i>
      </div>
    </div>
  );
}

/** Las tarjetas que se están enseñando, por encima de todo. */
export function CardReveals({ shows, B, G }: { shows: CardShow[]; B: Board; G: GameState }) {
  return createPortal(
    <div className="card-layer" aria-hidden>
      {shows.map((s) => <Reveal key={s.id} show={s} B={B} G={G} />)}
    </div>,
    overlayRoot(),
  );
}
