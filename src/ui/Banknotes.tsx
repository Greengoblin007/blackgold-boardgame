// Billetes de Solares (dibujados con CSS, uno por valor y color) y los montones de cada jugador.
// Los billetes son los del motor (como en Hotel): cada jugador lleva los suyos, y los valores
// y el reparto inicial son del tablero.

import { money } from './format';
import type { Board } from '../boards/types';
import type { Notes } from '../engine/wallet';

/** Un billete: color por valor, con el importe en la moneda de la edición. */
export function Note({ d, B, style }: { d: number; B: Board; style?: React.CSSProperties }) {
  const v = d * B.currency.scale;
  // (El símbolo, delante o detrás, como se escribe en esa moneda: $500, 500 €.)
  const sym = <i>{B.currency.symbol}</i>;
  return (
    <span className={`note n${d} ed-${B.id}`} style={style}>
      {B.currency.position === 'prefix' && sym}
      <b>{v >= 1000 ? `${v / 1000}k` : v}</b>
      {B.currency.position === 'suffix' && sym}
    </span>
  );
}

/** Los billetes de un jugador en montones por valor (como en Hotel), con cuántos hay de cada uno. */
export function Banknotes({ notes, B }: { notes: Notes; B: Board }) {
  return (
    <div className="banknotes">
      {B.layout.denominations.map((d) => {
        const n = notes[d] ?? 0;
        return (
          <div key={d} className={`pile${n === 0 ? ' empty' : ''}`} title={`${n} × ${money(B, d, B.language === "en" ? "en" : "es")}`}>
            {Array.from({ length: Math.max(1, Math.min(n, 4)) }, (_, i) => (
              <Note key={i} d={d} B={B} style={{ transform: `translate(${i * 5}%, ${-i * 9}%) rotate(${(i % 2 ? 1 : -1) * i * 2}deg)` }} />
            ))}
            {n > 0 && <span className="count">×{n}</span>}
          </div>
        );
      })}
    </div>
  );
}

/** Cuántos billetes se dibujan como mucho en un fajo que vuela (más, no se distinguen). */
const MAX_DRAWN = 8;

/** Un fajo abierto en abanico: cada billete (los de más valor, encima) con su giro. */
export function Fan({ notes, B }: { notes: Notes; B: Board }) {
  const drawn = B.layout.denominations.flatMap((d) => Array.from({ length: notes[d] ?? 0 }, () => d)).slice(0, MAX_DRAWN).reverse();
  return (
    <span className="money-fan">
      {drawn.map((d, i) => {
        const k = i - (drawn.length - 1) / 2;
        return <Note key={i} d={d} B={B} style={{ transform: `translate(-50%, -50%) translate(${k * 10}%, ${-Math.abs(k) * 6}%) rotate(${k * 5}deg)` }} />;
      })}
    </span>
  );
}
