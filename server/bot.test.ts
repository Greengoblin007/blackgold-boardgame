import { describe, expect, it } from 'vitest';
import { DEFAULT_RULES, apply, newGame } from '../src/engine/engine';
import { comment, reactEmoji, reply } from './bot';

const game = () => {
  const G = newGame('puerto-albar', [{ name: 'Ana', color: 0 }, { name: 'Bit', color: 1 }], DEFAULT_RULES, () => 0, { order: false });
  G.turn = 0;
  return G;
};
const dice = (a: number, b: number) => { const q = [a, b].map((d) => (d - 0.5) / 6); return () => q.shift() ?? 0; };

describe('charla de las IA', () => {
  it('saluda por su nombre, en los dos idiomas', () => {
    const r = reply('hola a todos', 'Ana', 1, game());
    expect(r?.es).toMatch(/Ana|perder|Hola hola/);
    expect(r?.en).toBeTruthy();
  });

  it('dice cuánto dinero tiene, con la moneda de la edición', () => {
    const r = reply('¿cuánto dinero tienes?', 'Ana', 1, game());
    expect(r?.es).toContain('1.500 €');
    expect(r?.en).toContain('1,500 €');
  });

  it('celebra cuando le pagan alquiler', () => {
    const prev = game();
    prev.holdings[39] = { owner: 1, houses: 2, mortgaged: false };
    prev.players[0].pos = 36;
    const r = apply(prev, 0, { t: 'roll' }, dice(1, 2));
    if (!r.ok) throw new Error(r.error);
    const next = r.state;
    const saidSomething = Array.from({ length: 20 }, () => comment(prev, next, 0, { t: 'roll' }, 1)).some(Boolean);
    expect(saidSomething).toBe(true);
    // Quien paga (aquí, como si Ana fuera una IA) se lleva las manos a la cabeza.
    expect(reactEmoji(prev, next, 0, 0)).toBe('😱');
  });
});
