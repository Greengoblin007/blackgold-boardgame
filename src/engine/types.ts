import type { Notes } from './wallet';

// Estado y acciones del motor. Todo es JSON plano: el servidor lo guarda y lo envía tal cual.

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 6;
export const NAME_MAX = 14;
export const PLAYER_COLORS = ['#d9453b', '#2f6fd6', '#2f9e55', '#e8b417', '#8e44ad', '#16a2a6'];

/** Reglas que se eligen en la sala de espera. */
export interface Rules {
  /** Si el jugador no compra, la propiedad se subasta. */
  auctionOnDecline: boolean;
  /** Impuestos y multas van a un bote que cobra quien cae en la casilla de descanso. */
  freeParkingPot: boolean;
  /** Las casas se construyen y venden de forma uniforme dentro del grupo. */
  evenBuild: boolean;
  /** Con el grupo completo, el alquiler del solar sin casas es doble. */
  doubleRentFullGroup: boolean;
}

export const DEFAULT_RULES: Rules = {
  auctionOnDecline: true,
  freeParkingPot: false,
  evenBuild: true,
  doubleRentFullGroup: true,
};

export interface JailCard {
  deck: string;
  id: string;
}

export interface Player {
  name: string;
  color: number;
  /** Siempre igual a lo que suman sus billetes. */
  cash: number;
  /** Sus billetes: cuántos de cada valor ("500": 2…). */
  notes: Notes;
  pos: number;
  inJail: boolean;
  /** Tiradas fallidas en la cárcel en esta estancia. */
  jailTries: number;
  jailCards: JailCard[];
  out: boolean;
}

/** Situación de una casilla comprable. `houses`: 0-4 casas, 5 = hotel. */
export interface Holding {
  owner: number | null;
  houses: number;
  mortgaged: boolean;
}

/** A quién se paga: un jugador, el banco (null) o el bote. */
export type Payee = number | null | 'pot';

export interface Debt {
  debtor: number;
  items: { to: Payee; amount: number }[];
  /** No es que no le llegue: se le pide pagar (una tarjeta de «cada jugador te paga», en modo
   *  pausado) y paga él, con sus billetes. */
  asked?: boolean;
}

/** Qué hacer cuando se resuelven las deudas pendientes. */
export type Resume = { k: 'land' } | { k: 'jailMove'; steps: number };

export type Phase =
  /** Tirada inicial: cada aspirante tira los dados y empieza quien saque más (los empatados
   *  en lo más alto vuelven a tirar). `rolls`: lo que ha sacado cada jugador en esta ronda. */
  | { t: 'order'; contenders: number[]; rolls: (number | null)[] }
  /** El jugador del turno tira (o, en la cárcel, paga / usa tarjeta / intenta dobles). */
  | { t: 'roll' }
  /** Ha caído en una tarjeta y la roba él, pulsando el mazo (modo pausado; jugada `draw`). */
  | { t: 'draw'; deck: string }
  /** Momento intermedio mientras se mueve una ficha (nunca queda así al acabar una acción). */
  | { t: 'moving' }
  | { t: 'buy'; sq: number }
  /** `order`: jugadores que siguen pujando; `cur`: a quién le toca dentro de `order`. */
  | { t: 'auction'; sq: number; high: number; bidder: number | null; order: number[]; cur: number }
  /** El primer deudor debe reunir dinero (vender, hipotecar) y pagar, o declararse en quiebra. */
  | { t: 'debt'; debts: Debt[]; resume: Resume }
  /** Pago a mano (modo pausado, como en Hotel): quien paga elige sus billetes (jugada `pay`). */
  | { t: 'pay'; debt: Debt; resume: Resume }
  /** Quien ha cobrado de más devuelve el cambio justo, eligiendo él los billetes (jugada
   *  `giveChange`; en modo dinámico y las IA, al momento). Luego sigue `resume`. */
  | { t: 'change'; by: number; to: number; amount: number; resume: Phase }
  | { t: 'end' }
  | { t: 'over' };

export interface Offer {
  cash: number;
  squares: number[];
  jailCards: number;
}

export interface Trade {
  from: number;
  to: number;
  give: Offer;
  get: Offer;
}

/** Dato de una entrada del registro: la interfaz lo traduce y lo formatea. */
export type LogParam = string | number | { m: number } | { sq: number } | { pl: number } | { card: string };

export interface LogEntry {
  k: string;
  p?: Record<string, LogParam>;
}

/** Lo que ha pasado en la última acción, en orden: la interfaz lo anima y lo hace sonar. */
export type Fx =
  | { t: 'move'; p: number; from: number; to: number; how: 'walk' | 'back' | 'jump' }
  /** `notes`: los billetes que se entregan; `change`: la vuelta (de quien cobra, o del banco si no
   *  la tiene justa), que vuelve a quien paga. */
  | { t: 'money'; from: Payee; to: Payee; amount: number; notes: Notes; change?: { from: Payee; notes: Notes; amount: number }; isChange?: boolean }
  /** Una entrada del registro (`k`), con el jugador al que se refiere. */
  /** Una entrada del registro (`k`), con el jugador al que se refiere (y la tarjeta, si es una). */
  | { t: 'ev'; k: string; p?: number; to?: number; card?: string };

/** Lo que se va apuntando para el resumen del final de la partida. */
export interface GameStats {
  /** Patrimonio de cada jugador al empezar cada turno (la gráfica). */
  worth: number[][];
  /** Alquiler cobrado por cada jugador, y por cada casilla. */
  rentIn: number[];
  rentSq: Record<number, number>;
  /** El alquiler más caro que se ha pagado. */
  maxRent: { from: number; to: number; sq: number; m: number } | null;
}

export interface GameState {
  v: 1;
  /** Identifica la partida (para apuntarla una sola vez en el historial). */
  id?: string;
  board: string;
  rules: Rules;
  players: Player[];
  /** Una por casilla (las no comprables se quedan con owner null). */
  holdings: Holding[];
  bank: { houses: number; hotels: number };
  turn: number;
  phase: Phase;
  dice: [number, number] | null;
  /** Dobles seguidos en este turno. */
  doubles: number;
  /** El jugador del turno vuelve a tirar (sacó dobles). */
  again: boolean;
  /** Mazos: ids en orden de robo (la tarjeta robada vuelve al fondo). */
  decks: Record<string, string[]>;
  pot: number;
  trade: Trade | null;
  /** Ofertas que ha hecho en este turno el jugador del turno (la IA hace como mucho una). */
  offered: number;
  /** Tratos rechazados hace poco (tradeKey), para no insistir con lo mismo. */
  declined: string[];
  /** Última tarjeta robada (para enseñarla). */
  card: { deck: string; id: string; player: number; seq: number } | null;
  log: LogEntry[];
  fx: Fx[];
  /** Cifras para el resumen final (las partidas de antes no las tienen). */
  stats?: GameStats;
  /** La última jugada (quién y qué): el puntero de los rivales la repite en pantalla. */
  last?: { by: number; action: Action };
  winner: number | null;
  /** Sube con cada acción aplicada. */
  seq: number;
}

export type Action =
  /** `holdPay` (modo pausado): lo que pase al caer se hace a mano: pagar (fase `pay`) y robar
   *  tarjeta (fase `draw`). Vale en cualquier jugada que mueva la ficha. */
  | { t: 'roll'; holdPay?: boolean }
  /** `notes` (en las que pagan): los billetes que elige quien paga; si no, los elige el juego. */
  | { t: 'payJail'; notes?: Notes }
  | { t: 'useJailCard' }
  | { t: 'buy'; notes?: Notes }
  | { t: 'decline' }
  | { t: 'bid'; amount: number }
  | { t: 'pass' }
  | { t: 'build'; sq: number; notes?: Notes }
  | { t: 'sell'; sq: number }
  | { t: 'mortgage'; sq: number }
  | { t: 'unmortgage'; sq: number; notes?: Notes }
  | { t: 'payDebt'; notes?: Notes }
  | { t: 'pay'; notes?: Notes; holdPay?: boolean }
  /** Robar la tarjeta del mazo en que ha caído (modo pausado). */
  | { t: 'draw'; holdPay?: boolean }
  | { t: 'giveChange'; notes?: Notes }
  | { t: 'bankrupt' }
  | { t: 'endTurn' }
  | { t: 'propose'; to: number; give: Offer; get: Offer }
  | { t: 'acceptTrade' }
  | { t: 'rejectTrade' }
  | { t: 'cancelTrade' }
  /** Abandonar: como una quiebra ante el banco (en cualquier momento). */
  | { t: 'resign' };

export type Result = { ok: true; state: GameState } | { ok: false; error: string };

export type Rng = () => number;
