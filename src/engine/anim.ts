// Calendario de lo que se ve tras una acción (dados, fichas, dinero), a partir de G.fx.
// Lo usan la interfaz, para animar, y las IA (local y servidor), para esperar a que termine.

import type { Fx, GameState } from './types';

/** Tiempos base (velocidad normal, ms). La interfaz los multiplica por la velocidad elegida. */
export const BASE = {
  dice: 1300,
  /** Cada casilla que avanza una ficha (un saltito). */
  hop: 380,
  /** A la cárcel: un solo salto largo, cruzando el tablero. */
  jump: 900,
  /** Pausa entre dos movimientos seguidos (llega a una tarjeta y la tarjeta lo mueve). */
  pause: 500,
  /** Lo que tarda en volar un billete; los siguientes salen escalonados. */
  flight: 3000, // (como en Hotel: billetes grandes que cruzan despacio, para seguirlos con la vista)
  flightGap: 350,
  /** Lo que tarda en volar la vuelta (sale cuando el fajo va por la mitad). */
  change: 0.45,
  /** Una tarjeta: sale del mazo, se da la vuelta y se queda a la vista para leerla. */
  card: 5200,
  settle: 350,
};

export type Step = { at: number; fx: Fx; ms: number };

const BOARD = 40;

export function hops(f: Extract<Fx, { t: 'move' }>): number {
  if (f.how === 'jump') return 1;
  const d = f.how === 'walk' ? f.to - f.from : f.from - f.to;
  return ((d % BOARD) + BOARD) % BOARD || BOARD;
}

/**
 * Cuándo empieza cada efecto (ms desde la acción) y cuánto dura. `moved`: cuándo acaban
 * el dado y las fichas (hasta entonces la interfaz enseña el estado anterior); `total`: todo.
 */
/** `extraDice`: ms de más que rueda la tirada (lanzada con fuerza con un gesto). */
export function timeline(fx: Fx[], k = 1, extraDice = 0): { steps: Step[]; moved: number; total: number } {
  const steps: Step[] = [];
  let t = 0;
  let moved = 0;
  let flying = 0;
  let lastWasMove = false;
  for (const f of fx) {
    if (f.t === 'ev' && f.k === 'roll') {
      steps.push({ at: t, fx: f, ms: BASE.dice * k + extraDice });
      t += BASE.dice * k + extraDice;
      moved = t;
    } else if (f.t === 'move') {
      if (lastWasMove) t += BASE.pause * k;
      const ms = (f.how === 'jump' ? BASE.jump : hops(f) * BASE.hop) * k;
      steps.push({ at: t, fx: f, ms });
      t += ms;
      moved = t;
    } else if (f.t === 'money') {
      // Los billetes salen uno tras otro, pero sin hacer esperar al resto de la jugada.
      const at = Math.max(t, flying);
      steps.push({ at, fx: f, ms: BASE.flight * k * (f.change ? 1 + BASE.change : 1) });
      flying = at + BASE.flightGap * k;
    } else if (f.t === 'ev' && f.k === 'card') {
      // Lo que diga la tarjeta (moverse, pagar…) espera a que se haya leído.
      steps.push({ at: t, fx: f, ms: BASE.card * k });
      t += BASE.card * k;
    } else steps.push({ at: t, fx: f, ms: 0 });
    lastWasMove = f.t === 'move';
  }
  const last = steps.reduce((m, s) => Math.max(m, s.at + s.ms), 0);
  return { steps, moved, total: last > 0 ? last + BASE.settle * k : 0 };
}

/** Lo que tarda en verse la última acción de G (a velocidad normal). */
export const animationMs = (G: GameState) => timeline(G.fx ?? []).total;
