// El tablero: rejilla de 11 × 11 con las 40 casillas alrededor y el centro libre para el juego.
// Las fichas van en una capa aparte, encima: así se deslizan de casilla en casilla dando un
// saltito en cada una (como los coches de Hotel), en vez de aparecer de golpe.

import { phrase } from '../i18n/langs';
import { deckColor } from './Cards';
import { useEffect, useRef, type ReactNode } from 'react';
import type { Board } from '../boards/types';
import { PLAYER_COLORS, type GameState } from '../engine/engine';
import { HotelIcon, HouseIcon } from './Buildings';
import { money } from './format';
import type { Lang } from './i18n';

type Side = 'b' | 'l' | 't' | 'r';

/** Fila, columna y lado (b, l, t, r) de la casilla i, con la salida abajo a la derecha. */
function place(i: number): { row: number; col: number; side: Side } {
  if (i <= 10) return { row: 11, col: 11 - i, side: 'b' };
  if (i <= 20) return { row: 11 - (i - 10), col: 1, side: 'l' };
  if (i <= 30) return { row: 1, col: 1 + (i - 20), side: 't' };
  return { row: 1 + (i - 30), col: 11, side: 'r' };
}

// Medidas de la rejilla (como en index.css): esquinas de 1,55 y casillas de 1.
const CORNER = 1.55;
const TOTAL = CORNER * 2 + 9;
/** Centro de la fila o columna n (1..11), en % del tablero. */
function center(n: number): number {
  const start = n === 1 ? 0 : CORNER + (n - 2);
  const size = n === 1 || n === 11 ? CORNER : 1;
  return ((start + size / 2) / TOTAL) * 100;
}


export function BoardView(props: {
  G: GameState;
  B: Board;
  lang: Lang;
  /** Dónde se pinta cada ficha (durante la animación, no es aún su casilla final). */
  tokens: number[];
  /** Lo que dura el salto en curso (0: sin animación). */
  hopMs?: number;
  selected: number | null;
  onSelect: (i: number) => void;
  /** Calle cuya pieza recién construida aún tienes que colocar (modo pausado): no se pinta aún. */
  placing?: number | null;
  /** Casillas resaltadas (donde puedes construir, tras pulsar «Construir»). */
  highlight?: number[];
  children: ReactNode;
}) {
  const { G, B, lang } = props;
  // Calles donde acaba de subir el número de edificios: su pieza nueva se anima.
  // (Se recuerda un rato: la pantalla se repinta a menudo y quitar la clase cortaría la animación.)
  const prevHouses = useRef<number[] | null>(null);
  const popUntil = useRef(new Map<number, number>());
  const now = performance.now();
  // Lo que se ve: sin la pieza por colocar (un hotel por colocar deja ver las cuatro casas).
  const shown = G.holdings.map((h, i) => (props.placing === i && h.houses > 0 ? h.houses - 1 : h.houses));
  shown.forEach((n, i) => {
    if (prevHouses.current !== null && n > (prevHouses.current[i] ?? 0)) popUntil.current.set(i, now + 1200);
  });
  const popped = G.holdings.map((_, i) => (popUntil.current.get(i) ?? 0) > now);
  useEffect(() => {
    prevHouses.current = shown;
  });
  return (
    <div className="board">
      {B.squares.map((sq, i) => {
        const { row, col, side } = place(i);
        const h = { ...G.holdings[i], houses: shown[i] };
        const corner = i % 10 === 0;
        const owner = h.owner !== null ? PLAYER_COLORS[G.players[h.owner].color] : undefined;
        return (
          <button
            key={sq.id}
            className={`sq side-${side}${corner ? ' corner' : ''}${props.selected === i ? ' selected' : ''}${h.mortgaged ? ' mortgaged' : ''}${owner ? ' owned' : ''}${props.placing === i ? ' place-target' : ''}${props.highlight?.includes(i) ? ' build-target' : ''}`}
            style={{ gridRow: row, gridColumn: col, ...(owner ? { '--owner': owner } : {}) } as React.CSSProperties}
            onClick={() => props.onSelect(i)}
            data-ghost={`sq-${i}`}
            title={sq.name}
          >
            {sq.group && (
              <span className="band" style={{ backgroundColor: B.groups[sq.group].color }}>
                {/* La pieza recién construida brota del suelo (la clave cambia: se vuelve a montar). */}
                {h.houses === 5 ? (
                  <span key="hotel" className={`bld${popped[i] ? ' pop' : ''}`}><HotelIcon /><Dust /></span>
                ) : (
                  Array.from({ length: h.houses }, (_, k) => (
                    <span key={k} className={`bld${popped[i] && k === h.houses - 1 ? ' pop' : ''}`}><HouseIcon />{popped[i] && k === h.houses - 1 && <Dust />}</span>
                  ))
                )}
              </span>
            )}
            <span className="sq-body">
              {/* Los países de Oro Negro llevan su bandera. */}
              {B.flags[sq.id] && <img className="sq-flag" src={`/flags/${B.flags[sq.id]}.svg`} alt="" draggable={false} />}
              {/* La flecha de la salida apunta hacia donde se avanza (a la izquierda, por abajo). */}
              {B.icons[sq.kind] && <span className={`sq-icon${sq.kind === 'start' ? ' flip' : ''}`}>{B.icons[sq.kind]}</span>}
              {/* La «?» de cada casilla de tarjeta, del color de su mazo. */}
              {sq.kind === 'card' && <span className="sq-icon sq-q" style={{ color: deckColor(B, sq.deck!) }}>?</span>}
              <span className="sq-name">{sq.name}</span>
              {sq.price !== undefined && <span className="sq-price">{money(B, sq.price, lang)}</span>}
              {sq.kind === 'tax' && <span className="sq-price">{money(B, sq.amount!, lang)}</span>}
              {/* Lo que se cobra al pasar por ella, a la vista (como el precio de una calle). */}
              {sq.kind === 'start' && <span className="sq-price sq-salary">{phrase(lang, 'Cobra', 'Collect')} {money(B, B.layout.salary, lang)}</span>}
            </span>
          </button>
        );
      })}
      <div className="center">{props.children}</div>
      <Tokens G={G} tokens={props.tokens} hopMs={props.hopMs ?? 0} />
    </div>
  );
}

/** Desplazamiento hacia el borde exterior de la casilla (para no tapar el nombre), en %. */
const OUTWARD: Record<Side, [number, number]> = { b: [0, 2.2], t: [0, -2.2], l: [-2.2, 0], r: [2.2, 0] };
/** En las esquinas, hacia la punta de fuera (el centro es para el nombre y el icono). */
const CORNER_OUT: Record<number, [number, number]> = { 0: [3.4, 4.3], 10: [-3.4, 4.3], 20: [-3.4, -4.3], 30: [3.4, -4.3] };
const GAP = 2.1;

function Tokens({ G, tokens, hopMs }: { G: GameState; tokens: number[]; hopMs: number }) {
  return (
    <div className="token-layer" aria-hidden>
      {G.players.map((p, k) => {
        if (p.out || tokens[k] === undefined) return null;
        const pos = tokens[k];
        // Si hay varias fichas en la misma casilla, se reparten en filas de tres.
        const mates = G.players.flatMap((q, j) => (!q.out && tokens[j] === pos ? [j] : []));
        const idx = mates.indexOf(k);
        const rows = Math.ceil(mates.length / 3);
        const row = Math.floor(idx / 3);
        const inRow = Math.min(3, mates.length - row * 3);
        const { row: r, col: c, side } = place(pos);
        const corner = pos % 10 === 0;
        const [ox, oy] = corner ? CORNER_OUT[pos] : OUTWARD[side];
        const x = center(c) + ox + (idx % 3 - (inRow - 1) / 2) * GAP;
        // En las esquinas, las filas se apilan desde la punta de fuera hacia dentro (no centradas):
        // así no tapan el nombre ni lo que se cobra en la salida.
        const y = center(r) + oy + (corner ? (oy > 0 ? row - (rows - 1) : row) : row - (rows - 1) / 2) * GAP;
        return (
          <div key={k} className="tk" data-player={k} style={{ left: `${x}%`, top: `${y}%`, transitionDuration: `${hopMs}ms`, ['--hop' as string]: `${hopMs}ms` }}>
            {/* Cada casilla nueva vuelve a montar la ficha: así repite el saltito. */}
            <span key={pos} className={`token${k === G.turn ? ' active' : ''}${p.inJail ? ' jailed' : ''}`} style={{ background: PLAYER_COLORS[p.color] }} title={p.name}>
              {p.name[0]?.toUpperCase()}
            </span>
            <i key={`s${pos}`} className="tk-shadow" />
          </div>
        );
      })}
    </div>
  );
}

/** Polvareda al brotar un edificio (como en Hotel). */
function Dust() {
  return (
    <span className="dust" aria-hidden>
      {[-1, -0.5, 0, 0.5, 1].map((d, k) => (
        <i key={k} style={{ ['--x' as string]: `${50 + d * 40}%`, ['--dx' as string]: `${d * 0.9}em`, ['--d' as string]: `${0.15 + Math.abs(d) * 0.08}s` }} />
      ))}
    </span>
  );
}
