// Jugador IA: decide una acción a partir del estado (igual en local y en el servidor), en tres
// niveles de dificultad (como en Hotel).
//
//  - Fácil: juega por impulso. Compra casi todo aunque se quede sin colchón, a veces deja pasar
//    una buena casilla, valora las casillas por su precio (no ve los grupos), construye a ratos,
//    puja poco y no negocia (acepta cualquier trato que parezca darle más dinero del que vale).
//  - Normal: compra si le queda colchón, completa grupos, construye en sus grupos más caros,
//    puja hasta lo que vale para ella y negocia lo que le falta para completar un grupo.
//  - Difícil: juega como un veterano del género.
//    · Guarda dinero según el peligro real: los alquileres rivales que puede pisar en las
//      próximas 12 casillas.
//    · Construye primero hasta 3 casas por casilla (donde el alquiler da el gran salto) y en los
//      grupos que más rinden por cada casa, y hipoteca casillas sueltas para financiarlo.
//    · Puja más alto por lo que le completa o bloquea un grupo, negocia más a menudo y nunca
//      regala un grupo completo a un rival sin llevarse otro.

import { getBoard } from '../boards';
import type { Board } from '../boards/types';
import { choosePayment, exact } from './wallet';
import {
  actorToMove, houseCost, isOwnable, mortgageValue, ownedBy, ownsGroup, tradeKey, tradeTime, unmortgageCost,
  whyNotBuild, whyNotMortgage, whyNotSell, whyNotTrade, whyNotUnmortgage, type Action, type GameState, type Offer, type Rng, type Trade,
} from './engine';

export type AiLevel = 'easy' | 'normal' | 'hard';
export const AI_LEVELS: AiLevel[] = ['easy', 'normal', 'hard'];
export const isAiLevel = (v: unknown): v is AiLevel => AI_LEVELS.includes(v as AiLevel);

/** Qué asientos son IA y de qué nivel (null: una persona). */
export type Seats = (AiLevel | null)[];

interface Profile {
  /** Colchón mínimo y cuánto del peor alquiler rival guarda. */
  minReserve: number;
  reserveK: number;
  /** Colchón según lo que puede pisar en las próximas tiradas (no solo el peor del tablero). */
  riskAware: boolean;
  /** Ve los grupos al valorar casillas. */
  groupAware: boolean;
  /** Probabilidad de equivocarse al comprar (dejar pasar lo bueno). */
  mistake: number;
  /** Probabilidad de construir cuando podría (el fácil se despista). */
  buildChance: number;
  /** Prioriza llegar a 3 casas y los grupos que más rinden. */
  smartBuild: boolean;
  /** Hipoteca casillas sueltas para construir. */
  mortgageToBuild: boolean;
  /** Hasta cuánto puja respecto a lo que vale para ella. */
  bidK: number;
  /** Probabilidad de proponer un trato en un turno en que podría (0: nunca). */
  tradeChance: number;
  /** Cuánto más de lo que da quiere recibir en un trato. */
  acceptK: number;
  /** Rechaza tratos que completan un grupo al otro sin completarle uno a ella. */
  guardsGroups: boolean;
}

const PROFILES: Record<AiLevel, Profile> = {
  easy: {
    minReserve: 40, reserveK: 0.2, riskAware: false, groupAware: false, mistake: 0.2, buildChance: 0.35, smartBuild: false,
    mortgageToBuild: false, bidK: 0.9, tradeChance: 0, acceptK: 0.95, guardsGroups: false,
  },
  normal: {
    minReserve: 120, reserveK: 0.6, riskAware: false, groupAware: true, mistake: 0, buildChance: 1, smartBuild: false,
    mortgageToBuild: false, bidK: 1, tradeChance: 0.5, acceptK: 1.1, guardsGroups: false,
  },
  hard: {
    minReserve: 150, reserveK: 0.75, riskAware: true, groupAware: true, mistake: 0, buildChance: 1, smartBuild: true,
    mortgageToBuild: true, bidK: 1.15, tradeChance: 0.85, acceptK: 1.15, guardsGroups: true,
  },
};

/** A quién le toca decidir algo ahora (la respuesta a un intercambio va antes que el turno). */
export function pendingActor(G: GameState): number | null {
  if (G.phase.t === 'over') return null;
  if (G.trade) return G.trade.to;
  return actorToMove(G);
}

/** Alquiler que cobraría ahora mismo la casilla `i` (sin contar compañías ni el doble por grupo). */
function liveRent(G: GameState, B: Board, i: number): number {
  const h = G.holdings[i];
  const sq = B.squares[i];
  if (h.owner === null || h.mortgaged) return 0;
  if (sq.kind === 'property') return sq.rent![h.houses];
  if (sq.kind === 'transit') return sq.rent![B.squares.filter((s, j) => s.kind === 'transit' && G.holdings[j].owner === h.owner).length - 1];
  return 0;
}

/** Dinero que la IA quiere guardar por si cae en una casilla cara de un rival. */
function reserve(G: GameState, B: Board, p: number, P: Profile): number {
  const n = B.squares.length;
  let worst = 0;
  for (let i = 0; i < n; i++) {
    const h = G.holdings[i];
    if (h.owner === null || h.owner === p) continue;
    if (P.riskAware) {
      // Solo lo que puede pisar en la próxima tirada (2 a 12 casillas por delante).
      const ahead = (i - G.players[p].pos + n) % n;
      if (ahead < 2 || ahead > 12) continue;
      worst = Math.max(worst, liveRent(G, B, i));
    } else if (B.squares[i].kind === 'property' && h.houses > 0 && !h.mortgaged) worst = Math.max(worst, B.squares[i].rent![h.houses]);
  }
  return Math.max(P.minReserve, Math.min(worst * P.reserveK, 700));
}

/** Lo que vale una casilla para `p`: su precio, y bastante más si le completa (o le estropea a otro) un grupo. */
function worth(G: GameState, B: Board, p: number, i: number, P: Profile): number {
  const sq = B.squares[i];
  let v = sq.price!;
  if (!P.groupAware) return v;
  if (sq.group) {
    // Se mira el resto del grupo (sin esta casilla, sea de quien sea ahora).
    const others = B.groupSquares[sq.group].filter((j) => j !== i).map((j) => G.holdings[j].owner);
    const mine = others.filter((o) => o === p).length;
    const rivals = new Set(others.filter((o) => o !== p));
    if (mine === others.length) v *= 1.8; // le completa el grupo
    else if (rivals.size === 1 && !rivals.has(null) && mine === 0) v *= 1.4; // se lo bloquea a otro
    else if (mine > 0) v *= 1.2;
  } else if (sq.kind === 'transit') {
    v *= 1 + 0.15 * B.squares.filter((s, j) => s.kind === 'transit' && G.holdings[j].owner === p).length;
  }
  return v;
}

/** Lo que rinde cada casa en un grupo: cuánto sube el alquiler con 3 casas por lo que cuestan. */
const groupYield = (B: Board, i: number) => (B.squares[i].rent![3] - B.squares[i].rent![0]) / (3 * houseCost(B, i));

/** Primera acción de gestión que merece la pena (construir, hipotecar para construir, levantar hipotecas), o null. */
function manage(G: GameState, B: Board, p: number, P: Profile, rng: Rng): Action | null {
  const cash = G.players[p].cash;
  const keep = reserve(G, B, p, P);
  const canBuild = ownedBy(G, p).filter((i) => whyNotBuild(G, B, p, i) === null);
  const order = (a: number, b: number) =>
    P.smartBuild
      ? Number(G.holdings[a].houses >= 3) - Number(G.holdings[b].houses >= 3) || groupYield(B, b) - groupYield(B, a)
      : B.squares[b].price! - B.squares[a].price! || G.holdings[a].houses - G.holdings[b].houses;
  if (rng() < P.buildChance) {
    const buildable = canBuild.filter((i) => cash - houseCost(B, i) >= keep).sort(order);
    if (buildable.length) return { t: 'build', sq: buildable[0] };
    // Sin dinero para construir: hipoteca una casilla suelta (que no es de un grupo completo).
    if (P.mortgageToBuild && canBuild.length) {
      const target = [...canBuild].sort(order)[0];
      const spare = ownedBy(G, p)
        .filter((i) => !isFull(G, B, p, i) && whyNotMortgage(G, B, p, i) === null)
        .sort((a, b) => mortgageValue(B, b) - mortgageValue(B, a))[0];
      if (spare !== undefined && cash + mortgageValue(B, spare) - houseCost(B, target) >= keep) return { t: 'mortgage', sq: spare };
    }
  }
  // Levantar hipotecas si sobra mucho (antes las de grupos completos; el difícil, solo esas).
  const mortgaged = ownedBy(G, p)
    .filter((i) => whyNotUnmortgage(G, B, p, i) === null && cash - unmortgageCost(B, i) >= keep * 2)
    .filter((i) => !P.mortgageToBuild || isFull(G, B, p, i))
    .sort((a, b) => Number(isFull(G, B, p, b)) - Number(isFull(G, B, p, a)));
  if (mortgaged.length) return { t: 'unmortgage', sq: mortgaged[0] };
  return null;
}

const isFull = (G: GameState, B: Board, p: number, i: number) => !!B.squares[i].group && ownsGroup(G, B, p, B.squares[i].group!);

/** Cómo reunir dinero: vender edificios, y si no, hipotecar lo que menos duele. */
function raise(G: GameState, B: Board, p: number): Action | null {
  const sell = ownedBy(G, p).filter((i) => whyNotSell(G, B, p, i) === null);
  if (sell.length) return { t: 'sell', sq: sell.sort((a, b) => houseCost(B, a) - houseCost(B, b))[0] };
  const mort = ownedBy(G, p)
    .filter((i) => whyNotMortgage(G, B, p, i) === null)
    .sort((a, b) => Number(isFull(G, B, p, a)) - Number(isFull(G, B, p, b)) || mortgageValue(B, a) - mortgageValue(B, b));
  if (mort.length) return { t: 'mortgage', sq: mort[0] };
  return null;
}

/**
 * Un trato que le complete a `p` un grupo: pide a quien tiene lo que le falta y ofrece dinero
 * y, si lo tiene, una casilla que al otro le complete un grupo suyo (cambio de grupos).
 * A otra IA solo le propone lo que aceptaría; a una persona, una oferta razonable.
 */
function proposeTrade(G: GameState, B: Board, p: number, rng: Rng, P: Profile, seats?: Seats): Action | null {
  if (G.trade || (G.offered ?? 0) > 0 || rng() >= P.tradeChance) return null;
  const me = G.players[p];
  const keep = reserve(G, B, p, P);
  const free = (i: number) => !groupOf(B, i).some((j) => G.holdings[j].houses > 0);
  const deals: { t: Trade; score: number }[] = [];
  for (const [gid, group] of Object.entries(B.groupSquares)) {
    const mine = group.filter((i) => G.holdings[i].owner === p);
    const lacking = group.filter((i) => G.holdings[i].owner !== p);
    if (mine.length === 0 || lacking.length === 0 || !lacking.every(free)) continue;
    const owners = new Set(lacking.map((i) => G.holdings[i].owner));
    // Lo que falta, de un solo dueño; con la partida atascada, también una parte (lo de uno de
    // ellos), para ir juntando el grupo.
    if (owners.has(null) || (owners.size > 1 && !stalled(G, B))) continue;
    for (const q of owners as Set<number>) {
      const missing = lacking.filter((i) => G.holdings[i].owner === q);
      if (G.players[q].out) continue;
      const ask = missing.reduce((v, i) => v + worth(G, B, q, i, P), 0);
      const cap = missing.reduce((v, i) => v + worth(G, B, p, i, P), 0);
      // Una casilla de `p` que a `q` le complete otro grupo: le interesa más que el dinero.
      const swap = ownedBy(G, p).find((s) => {
        const g = B.squares[s].group;
        return g && g !== gid && free(s) && B.groupSquares[g].every((j) => j === s || G.holdings[j].owner === q);
      });
      const swapValue = swap !== undefined ? worth(G, B, q, swap, P) : 0;
      const other = seats?.[q];
      const deal = (cash: number): Trade => ({ from: p, to: q, give: { cash, squares: swap !== undefined ? [swap] : [], jailCards: 0 }, get: { cash: 0, squares: missing, jailCards: 0 } });
      let cash = Math.max(0, Math.ceil((ask * 1.1 - swapValue) / 10) * 10);
      // A otra IA, solo lo que aceptaría: se sube la oferta hasta que diga que sí (si se puede).
      // Con la partida atascada (nadie con un grupo completo) paga más: si no, entre IA nadie
      // vendía nunca y la partida no acababa.
      const top = Math.min(cap * (1 + stalled(G, B)), me.cash - keep);
      if (other) while (cash <= top && judge(G, B, deal(cash), PROFILES[other]) !== 'acceptTrade') cash += Math.max(10, Math.ceil(cash * 0.05 / 10) * 10);
      const cost = cash + (swap !== undefined ? B.squares[swap].price! : 0);
      if ((other ? cash > top : cost > cap) || me.cash - cash < keep) continue;
      const t = deal(cash);
      if (whyNotTrade(G, B, t) || (G.declined ?? []).includes(tradeKey(t))) continue;
      deals.push({ t, score: cap - cost });
    }
  }
  if (!deals.length) return null;
  const best = deals.sort((a, b) => b.score - a.score)[0].t;
  return { t: 'propose', to: best.to, give: best.give, get: best.get };
}

/** De 0 a 1: cuánto lleva la partida sin que nadie tenga un grupo donde construir. */
function stalled(G: GameState, B: Board): number {
  const turns = G.stats?.worth.length ?? 0;
  const anyGroup = Object.keys(B.groupSquares).some((g) => G.players.some((pl, i) => !pl.out && ownsGroup(G, B, i, g)));
  return anyGroup ? 0 : Math.min(1, Math.max(0, (turns - 4 * G.players.length) / (10 * G.players.length)));
}

const groupOf = (B: Board, i: number) => (B.squares[i].group ? B.groupSquares[B.squares[i].group!] : [i]);

/** ¿Completa este trato algún grupo a `who` (con lo que recibe)? */
function completesFor(G: GameState, B: Board, who: number, squares: number[]): boolean {
  return squares.some((i) => {
    const g = B.squares[i].group;
    return g !== undefined && B.groupSquares[g].every((j) => G.holdings[j].owner === who || squares.includes(j));
  });
}

/** ¿Aceptaría `tr.to` (con su forma de jugar) este trato? */
function judge(G: GameState, B: Board, tr: Trade, P: Profile): 'acceptTrade' | 'rejectTrade' {
  const p = tr.to;
  // (Un trato que ya no se puede cerrar, p. ej. porque el otro ha gastado el dinero: no.)
  if (whyNotTrade(G, B, tr) || !tradeTime(G)) return 'rejectTrade';
  const value = (o: Offer, receiver: number) =>
    o.cash + o.squares.reduce((s, i) => s + (G.holdings[i].mortgaged ? mortgageValue(B, i) * 0.8 : worth(G, B, receiver, i, P)), 0) + o.jailCards * 40;
  const gain = value(tr.give, p);
  // Lo que da la IA lo valora como lo valoraría el otro: no regala grupos completos.
  const loss = value(tr.get, tr.from);
  const leavesCash = G.players[p].cash - tr.get.cash >= reserve(G, B, p, P) * 0.5;
  // Darle un grupo completo al otro sin llevarse uno: solo muy bien pagado.
  const premium = P.guardsGroups && completesFor(G, B, tr.from, tr.get.squares) && !completesFor(G, B, p, tr.give.squares) ? 1.3 : 1;
  return gain >= loss * P.acceptK * premium && leavesCash ? 'acceptTrade' : 'rejectTrade';
}

/** `seats`: qué asientos son IA y de qué nivel (el de `p` decide cómo juega). */
export function decide(G: GameState, p: number, rng: Rng, seats?: Seats): Action {
  const B = getBoard(G.board);
  const P = PROFILES[seats?.[p] ?? 'normal'];
  const me = G.players[p];
  if (G.trade?.to === p) return { t: judge(G, B, G.trade, P) };
  const ph = G.phase;
  switch (ph.t) {
    case 'roll': {
      const m = manage(G, B, p, P, rng) ?? proposeTrade(G, B, p, rng, P, seats);
      if (m) return m;
      if (me.inJail && P.groupAware) {
        // Al principio conviene salir a comprar; con el tablero vendido, mejor quedarse dentro.
        const free = B.squares.filter((_, i) => isOwnable(B, i) && G.holdings[i].owner === null).length;
        if (me.jailCards.length && free > 6) return { t: 'useJailCard' };
        if (free > 10 && me.cash - B.layout.jailFine > reserve(G, B, p, P)) return { t: 'payJail' };
      }
      // Lo que pague al caer lo paga aparte, eligiendo sus billetes (su puntero lo hace en la bandeja).
      return { t: 'roll', holdPay: true };
    }
    case 'buy': {
      const price = B.squares[ph.sq].price!;
      const v = worth(G, B, p, ph.sq, P);
      if (rng() < P.mistake) return { t: 'decline' };
      if (me.cash >= price && (me.cash - price >= reserve(G, B, p, P) || v > price * 1.5)) return { t: 'buy' };
      return { t: 'decline' };
    }
    case 'auction': {
      const sq = ph.sq;
      // Hasta cuánto llega: lo que vale para ella, con algo de azar para que no sea predecible.
      const limit = Math.min(worth(G, B, p, sq, P) * P.bidK * (0.85 + rng() * 0.3), me.cash - reserve(G, B, p, P) * 0.5);
      const step = Math.max(1, Math.round(B.squares[sq].price! * 0.05));
      const bid = ph.high + step;
      if (ph.bidder !== p && bid <= limit) return { t: 'bid', amount: Math.round(bid) };
      return { t: 'pass' };
    }
    case 'debt': {
      const total = ph.debts[0].items.reduce((s, x) => s + x.amount, 0);
      // (Con sus billetes, que su puntero entrega uno a uno, si se paga a uno solo.)
      if (me.cash >= total) return ph.debts[0].items.length === 1 ? { t: 'payDebt', notes: choosePayment(B.layout.denominations, me.notes, total) } : { t: 'payDebt' };
      return raise(G, B, p) ?? { t: 'bankrupt' };
    }
    case 'end':
      return manage(G, B, p, P, rng) ?? { t: 'endTurn' };
    // Pagos y cambio, como en Hotel: con los billetes que propondría el juego (los que menos se
    // pasan; el cambio, justo), que su puntero entrega uno a uno.
    // (Si paga a varios, de uno en uno.)
    case 'pay':
      return { t: 'pay', notes: choosePayment(B.layout.denominations, me.notes, ph.debt.items[0].amount) };
    case 'draw':
      return { t: 'draw', holdPay: true };
    case 'change': {
      const notes = exact(B.layout.denominations, me.notes, ph.amount);
      return notes ? { t: 'giveChange', notes } : { t: 'giveChange' };
    }
    default:
      return { t: 'roll' };
  }
}
