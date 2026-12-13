// Puntero fantasma (como en Hotel): los clics con los que se hace cada jugada en pantalla. Así
// los demás ven al rival (persona o IA) pulsar los mismos botones que pulsarían ellos.
// Puro (sin DOM): el servidor y la partida local lo usan para medir cuánto dura.

import type { Action, GameState } from './types';
import type { Notes } from './wallet';

/** Un clic: el elemento con `data-ghost` (o el selector), y si hay que escribir algo en él. */
export interface GhostStep {
  target: string;
  type?: string;
  /** Un billete de la bandeja: clic corto (están todos juntos). */
  quick?: boolean;
}

/** Mueve el puntero, pulsa y espera un poco: lo que dura cada clic (más el final). */
export const GHOST_STEP_MS = 1500;
export const GHOST_TAIL_MS = 250;
export const GHOST_QUICK_MS = 800;
/** Dar el cambio va más deprisa que los demás pagos (para no frenar la partida). */
export const CHANGE_PACE = 0.5;
/** Como mucho, tantos billetes entregados uno a uno (si son más, la bandeja se paga igual). */
const MAX_NOTE_CLICKS = 10;

/** Pagar a mano (como en Hotel): entrega sus billetes uno a uno en la bandeja y pulsa PAGAR. */
export function payClicks(notes: Notes | undefined): GhostStep[] {
  if (!notes) return [];
  const give = Object.keys(notes).map(Number).sort((a, b) => b - a)
    .flatMap((d) => Array.from({ length: notes[d] ?? 0 }, () => ({ target: g(`give-${d}`), quick: true })))
    .slice(0, MAX_NOTE_CLICKS);
  return give.length ? [...give, { target: g('payGo') }] : [];
}
export const isPayStep = (s: GhostStep) => s.target.startsWith('[data-ghost="give-') || s.target === g('payGo');

const g = (name: string) => `[data-ghost="${name}"]`;

/** `scale`: la de la moneda de la edición (lo que se escribe en la puja es lo que se ve). */
export function ghostPlan(action: Action, scale = 1): GhostStep[] {
  switch (action.t) {
    case 'roll': return [{ target: g('roll') }];
    case 'payJail': return [{ target: g('payJail') }];
    case 'useJailCard': return [{ target: g('jailCard') }];
    case 'buy': return [{ target: g('buy') }];
    case 'decline': return [{ target: g('decline') }];
    case 'bid': return [{ target: g('bid-input'), type: String(action.amount * scale) }, { target: g('bid') }];
    case 'pass': return [{ target: g('pass') }];
    // Saldar una deuda: pulsa Pagar y, en la bandeja, entrega sus billetes.
    case 'payDebt': return [{ target: g('payDebt') }, ...payClicks(action.notes)];
    // Pagar al caer y devolver un cambio: con la bandeja de billetes.
    case 'pay':
    case 'giveChange':
      return payClicks(action.notes);
    case 'bankrupt': return [{ target: g('bankrupt') }];
    case 'endTurn': return [{ target: g('end') }];
    // Robar: pulsa el mazo en que ha caído.
    case 'draw': return [{ target: g('draw') }];
    case 'acceptTrade': return [{ target: g('accept') }];
    case 'rejectTrade': return [{ target: g('reject') }];
    case 'cancelTrade': return [{ target: g('cancelTrade') }];
    // Construir, vender e hipotecar: abre la ficha de la casilla, pulsa y la cierra.
    case 'build':
    case 'sell':
    case 'mortgage':
    case 'unmortgage':
      return [{ target: g(`sq-${action.sq}`) }, { target: g(action.t) }, { target: g('close') }];
    default:
      return [];
  }
}

/** Lo que tarda el puntero en hacer la última jugada de G (a velocidad normal). */
export function ghostMs(G: GameState): number {
  if (!G.last) return 0;
  const plan = ghostPlan(G.last.action);
  const k = G.last.action.t === 'giveChange' ? CHANGE_PACE : 1;
  return plan.length ? plan.reduce((s, st) => s + (st.quick ? GHOST_QUICK_MS : GHOST_STEP_MS), 0) * k + GHOST_TAIL_MS : 0;
}
