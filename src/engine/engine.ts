// Motor del juego: estado + apply(acción). Puro (sin DOM ni red): lo usan igual la partida
// local y el servidor. El azar (dados, barajar) entra siempre por `rng`.

import { getBoard } from '../boards';
import type { Board, CardEffect } from '../boards/types';
import { addNotes, breakdown, choosePayment, exact, subNotes, total as notesTotal } from './wallet';
import type { Action, Debt, GameState, LogParam, Offer, Payee, Phase, Result, Resume, Rng, Rules, Trade } from './types';
import type { Notes } from './wallet';

export * from './types';

const LOG_MAX = 300;
const OWNABLE = new Set(['property', 'transit', 'utility']);

/** Acción rechazada: el motor la lanza y apply() la devuelve como { ok: false }. */
class Refused extends Error {}
function no(code: string): never {
  throw new Refused(code);
}

// --- Partida nueva -------------------------------------------------------------

/** `order: false` empieza directamente con el primer jugador, sin tirada inicial (para pruebas). */
export function newGame(boardId: string, players: { name: string; color: number }[], rules: Rules, rng: Rng, { order = true } = {}): GameState {
  const B = getBoard(boardId);
  const L = B.layout;
  const G: GameState = {
    v: 1,
    // (Sin usar `rng`: así los dados de una partida no dependen de esto.)
    id: globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`,
    board: boardId,
    rules: { ...rules },
    players: players.map((p) => ({ name: p.name, color: p.color, cash: L.startingCash, notes: { ...L.startingNotes }, pos: 0, inJail: false, jailTries: 0, jailCards: [], out: false })),
    holdings: B.squares.map(() => ({ owner: null, houses: 0, mortgaged: false })),
    bank: { ...L.bank },
    turn: 0,
    phase: order ? { t: 'order', contenders: players.map((_, i) => i), rolls: players.map(() => null) } : { t: 'roll' },
    dice: null,
    doubles: 0,
    again: false,
    decks: Object.fromEntries(Object.entries(L.decks).map(([k, cards]) => [k, shuffle(cards.map((c) => c.id), rng)])),
    pot: 0,
    trade: null,
    card: null,
    log: [],
    fx: [],
    offered: 0,
    declined: [],
    winner: null,
    seq: 0,
  };
  G.stats = { worth: [G.players.map((_, i) => netWorth(G, i))], rentIn: G.players.map(() => 0), rentSq: {}, maxRent: null };
  log(G, 'start');
  if (order) log(G, 'orderStart');
  else log(G, 'turn', { pl: G.turn });
  return G;
}

function shuffle<T>(xs: T[], rng: Rng): T[] {
  for (let i = xs.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [xs[i], xs[j]] = [xs[j], xs[i]];
  }
  return xs;
}

const die = (rng: Rng) => Math.min(6, 1 + Math.floor(rng() * 6));

// --- Consultas (también las usa la interfaz) -----------------------------------------

export const isOwnable = (B: Board, i: number) => OWNABLE.has(B.squares[i]?.kind);
export const activePlayers = (G: GameState) => G.players.flatMap((p, i) => (p.out ? [] : [i]));
export const mortgageValue = (B: Board, i: number) => B.squares[i].mortgage ?? Math.floor(B.squares[i].price! / 2);
export const unmortgageCost = (B: Board, i: number) => Math.ceil(mortgageValue(B, i) * 1.1);
export const houseCost = (B: Board, i: number) => B.groups[B.squares[i].group!].houseCost;
export const ownedBy = (G: GameState, p: number) => G.holdings.flatMap((h, i) => (h.owner === p ? [i] : []));

export function ownsGroup(G: GameState, B: Board, p: number, group: string): boolean {
  return B.groupSquares[group].every((i) => G.holdings[i].owner === p);
}

const groupOf = (B: Board, i: number) => (B.squares[i].group ? B.groupSquares[B.squares[i].group!] : [i]);
const groupHasBuildings = (G: GameState, B: Board, i: number) => groupOf(B, i).some((j) => G.holdings[j].houses > 0);

/** Alquiler de la casilla `i` para quien cae en ella (sin contar si está hipotecada). */
export function rentFor(G: GameState, B: Board, i: number, opts: { rentFactor?: number; diceMultiplier?: number } = {}): number {
  const sq = B.squares[i];
  const h = G.holdings[i];
  if (h.owner === null) return 0;
  const sameKindOwned = B.squares.filter((s, j) => s.kind === sq.kind && G.holdings[j].owner === h.owner).length;
  switch (sq.kind) {
    case 'property':
      if (h.houses > 0) return sq.rent![h.houses];
      return sq.rent![0] * (G.rules.doubleRentFullGroup && ownsGroup(G, B, h.owner, sq.group!) ? 2 : 1);
    case 'transit':
      return sq.rent![sameKindOwned - 1] * (opts.rentFactor ?? 1);
    case 'utility': {
      const total = G.dice ? G.dice[0] + G.dice[1] : 0;
      return total * (opts.diceMultiplier ?? sq.diceMultiplier![sameKindOwned - 1]);
    }
    default:
      return 0;
  }
}

/** Quién tiene que mover ahora (las respuestas a un intercambio van aparte: G.trade.to). */
export function actorToMove(G: GameState): number | null {
  const ph = G.phase;
  switch (ph.t) {
    case 'auction':
      return ph.order[ph.cur];
    case 'debt':
      return ph.debts[0].debtor;
    case 'pay':
      return ph.debt.debtor;
    case 'change':
      return ph.by;
    case 'over':
      return null;
    default:
      return G.turn;
  }
}

/** Puede vender casas e hipotecar: en su turno (antes o después de tirar) o si debe dinero. */
export function canRaiseCash(G: GameState, p: number): boolean {
  const ph = G.phase;
  if (ph.t === 'debt') return ph.debts[0].debtor === p;
  return p === G.turn && (ph.t === 'roll' || ph.t === 'end');
}

/** Puede construir y levantar hipotecas: solo en su turno. */
export const canInvest = (G: GameState, p: number) => p === G.turn && (G.phase.t === 'roll' || G.phase.t === 'end');

/** Motivo por el que `p` no puede construir en `i` (null si puede). */
export function whyNotBuild(G: GameState, B: Board, p: number, i: number): string | null {
  const sq = B.squares[i];
  const h = G.holdings[i];
  if (sq?.kind !== 'property' || h.owner !== p) return 'notYours';
  if (!canInvest(G, p)) return 'notNow';
  if (!ownsGroup(G, B, p, sq.group!)) return 'needGroup';
  const group = B.groupSquares[sq.group!];
  if (group.some((j) => G.holdings[j].mortgaged)) return 'groupMortgaged';
  if (h.houses >= 5) return 'maxBuilt';
  if (G.rules.evenBuild && h.houses > Math.min(...group.map((j) => G.holdings[j].houses))) return 'uneven';
  if (G.players[p].cash < houseCost(B, i)) return 'noCash';
  if (h.houses < 4 ? G.bank.houses < 1 : G.bank.hotels < 1) return 'bankEmpty';
  return null;
}

export function whyNotSell(G: GameState, B: Board, p: number, i: number): string | null {
  const sq = B.squares[i];
  const h = G.holdings[i];
  if (sq?.kind !== 'property' || h.owner !== p) return 'notYours';
  if (!canRaiseCash(G, p)) return 'notNow';
  if (h.houses === 0) return 'nothingBuilt';
  if (G.rules.evenBuild && h.houses < Math.max(...B.groupSquares[sq.group!].map((j) => G.holdings[j].houses))) return 'uneven';
  return null;
}

export function whyNotMortgage(G: GameState, B: Board, p: number, i: number): string | null {
  const h = G.holdings[i];
  if (!isOwnable(B, i) || h.owner !== p) return 'notYours';
  if (!canRaiseCash(G, p)) return 'notNow';
  if (h.mortgaged) return 'mortgaged';
  if (groupHasBuildings(G, B, i)) return 'hasBuildings';
  return null;
}

export function whyNotUnmortgage(G: GameState, B: Board, p: number, i: number): string | null {
  const h = G.holdings[i];
  if (!isOwnable(B, i) || h.owner !== p) return 'notYours';
  if (!canInvest(G, p)) return 'notNow';
  if (!h.mortgaged) return 'notMortgaged';
  if (G.players[p].cash < unmortgageCost(B, i)) return 'noCash';
  return null;
}

/** Dinero + propiedades (hipotecadas, por lo que dan) + edificios a precio de coste. */
export function netWorth(G: GameState, p: number): number {
  const B = getBoard(G.board);
  let total = G.players[p].cash;
  for (const i of ownedBy(G, p)) {
    const h = G.holdings[i];
    total += h.mortgaged ? mortgageValue(B, i) : B.squares[i].price!;
    if (h.houses) total += h.houses * houseCost(B, i);
  }
  return total;
}

const DECLINED_MAX = 30;

/** Identifica un trato por quién pide qué a quién (para no repetir uno ya rechazado). */
export const tradeKey = (t: Trade) => `${t.from}>${t.to}:${[...t.get.squares].sort((a, b) => a - b).join(',')}`;

/** Problema de una oferta de intercambio (null si es válida). */
export function whyNotTrade(G: GameState, B: Board, t: Trade): string | null {
  if (t.from === t.to || !G.players[t.to] || G.players[t.to].out || G.players[t.from].out) return 'badPartner';
  const empty = (o: Offer) => o.cash === 0 && o.squares.length === 0 && o.jailCards === 0;
  if (empty(t.give) && empty(t.get)) return 'emptyTrade';
  for (const [owner, o] of [[t.from, t.give], [t.to, t.get]] as const) {
    if (!Number.isInteger(o.cash) || o.cash < 0 || o.cash > G.players[owner].cash) return 'noCash';
    if (!Number.isInteger(o.jailCards) || o.jailCards < 0 || o.jailCards > G.players[owner].jailCards.length) return 'badTrade';
    if (new Set(o.squares).size !== o.squares.length) return 'badTrade';
    for (const i of o.squares) {
      if (!Number.isInteger(i) || !isOwnable(B, i) || G.holdings[i].owner !== owner) return 'notYours';
      if (groupHasBuildings(G, B, i)) return 'hasBuildings';
    }
  }
  return null;
}

/** Se negocia en cualquier momento salvo con algo a medias (subasta, tirada inicial, pago, cambio). */
export const tradeTime = (G: GameState) => !['auction', 'order', 'pay', 'change', 'over'].includes(G.phase.t);

/** Tras una quiebra la fase puede haber cambiado (la comprobación de tipos no lo ve). */
const isOver = (G: GameState) => G.phase.t === 'over';

// --- Aplicar una acción ---------------------------------------------------------

export function apply(prev: GameState, actor: number, action: Action, rng: Rng): Result {
  const G = structuredClone(prev);
  G.fx = [];
  // Lo que haya que pagar al caer, a mano (modo pausado): la jugada lo pide.
  holdBy = (action as { holdPay?: boolean } | undefined)?.holdPay ? actor : null;
  try {
    step(G, getBoard(G.board), actor, action, rng);
    // Quien ha cobrado de más devuelve el cambio antes de seguir (como en Hotel).
    const o = owed.get(G);
    if (o) {
      owed.delete(G);
      const D = getBoard(G.board).layout.denominations;
      if (isOver(G) || G.players[o.by].out || G.players[o.to].out || !exact(D, G.players[o.by].notes, o.amount)) giveChangeNow(G, o.by, o.to, o.amount);
      else G.phase = { t: 'change', by: o.by, to: o.to, amount: o.amount, resume: G.phase };
    }
  } catch (e) {
    if (e instanceof Refused) return { ok: false, error: e.message };
    throw e;
  } finally {
    holdBy = null;
  }
  G.seq++;
  G.last = { by: actor, action };
  if (G.log.length > LOG_MAX) G.log.splice(0, G.log.length - LOG_MAX);
  return { ok: true, state: G };
}

function step(G: GameState, B: Board, actor: number, a: Action, rng: Rng) {
  if (G.phase.t === 'over') no('over');
  const me = G.players[actor];
  if (!Number.isInteger(actor) || !me || me.out) no('notPlayer');
  const ph = G.phase;
  const myTurn = actor === G.turn;
  const sqArg = (v: unknown) => (Number.isInteger(v) && (v as number) >= 0 && (v as number) < B.squares.length ? (v as number) : no('badSquare'));
  // Con un trato sobre la mesa la partida espera la respuesta: si no, se podía aceptar a media
  // subasta o a medio pago, con el dinero ya comprometido.
  if (G.trade && !['acceptTrade', 'rejectTrade', 'cancelTrade', 'resign'].includes(a?.t)) no('tradeOpen');

  switch (a?.t) {
    case 'roll': {
      if (ph.t === 'order' && myTurn) return orderRoll(G, ph, actor, rng);
      if (ph.t !== 'roll' || !myTurn) no('notNow');
      const d: [number, number] = [die(rng), die(rng)];
      G.dice = d;
      const total = d[0] + d[1];
      const double = d[0] === d[1];
      log(G, 'roll', { pl: actor, a: d[0], b: d[1] });
      if (me.inJail) {
        G.again = false;
        if (double) {
          leaveJail(G, actor);
          log(G, 'jailDoubles', { pl: actor });
          move(G, B, actor, total);
        } else if (++me.jailTries >= B.layout.maxJailTries) {
          log(G, 'jailForced', { pl: actor, m: { m: B.layout.jailFine } });
          if (charge(G, actor, [{ to: fineTo(G), amount: B.layout.jailFine }], { k: 'jailMove', steps: total })) {
            leaveJail(G, actor);
            move(G, B, actor, total);
          }
        } else {
          log(G, 'jailStay', { pl: actor });
          G.phase = { t: 'end' };
        }
        return;
      }
      if (double && ++G.doubles >= 3) {
        log(G, 'threeDoubles', { pl: actor });
        sendToJail(G, B, actor);
        G.phase = { t: 'end' };
        return;
      }
      G.again = double;
      move(G, B, actor, total);
      return;
    }

    case 'payJail': {
      if (ph.t !== 'roll' || !myTurn || !me.inJail) no('notNow');
      if (me.cash < B.layout.jailFine) no('noCash');
      pay(G, actor, fineTo(G), B.layout.jailFine, chosenNotes(G, actor, B.layout.jailFine, a.notes));
      leaveJail(G, actor);
      log(G, 'jailPaid', { pl: actor, m: { m: B.layout.jailFine } });
      return;
    }

    case 'useJailCard': {
      if (ph.t !== 'roll' || !myTurn || !me.inJail) no('notNow');
      const card = me.jailCards.shift() ?? no('noCard');
      G.decks[card.deck].push(card.id);
      leaveJail(G, actor);
      log(G, 'jailCard', { pl: actor });
      return;
    }

    case 'buy': {
      if (ph.t !== 'buy' || !myTurn) no('notNow');
      const price = B.squares[ph.sq].price!;
      if (me.cash < price) no('noCash');
      pay(G, actor, null, price, chosenNotes(G, actor, price, a.notes));
      G.holdings[ph.sq].owner = actor;
      log(G, 'buy', { pl: actor, sq: { sq: ph.sq }, m: { m: price } });
      finishMove(G);
      return;
    }

    case 'decline': {
      if (ph.t !== 'buy' || !myTurn) no('notNow');
      if (G.rules.auctionOnDecline) {
        const n = G.players.length;
        const order = Array.from({ length: n }, (_, k) => (G.turn + k) % n).filter((i) => !G.players[i].out);
        G.phase = { t: 'auction', sq: ph.sq, high: 0, bidder: null, order, cur: 0 };
        log(G, 'auctionStart', { sq: { sq: ph.sq } });
      } else {
        log(G, 'declined', { pl: actor, sq: { sq: ph.sq } });
        finishMove(G);
      }
      return;
    }

    case 'bid': {
      if (ph.t !== 'auction' || ph.order[ph.cur] !== actor) no('notNow');
      const amount = a.amount;
      if (!Number.isInteger(amount) || amount <= ph.high) no('bidTooLow');
      if (amount > me.cash) no('noCash');
      ph.high = amount;
      ph.bidder = actor;
      ph.cur = (ph.cur + 1) % ph.order.length;
      log(G, 'bid', { pl: actor, m: { m: amount } });
      checkAuction(G);
      return;
    }

    case 'pass': {
      if (ph.t !== 'auction' || ph.order[ph.cur] !== actor) no('notNow');
      leaveAuction(G, actor);
      return;
    }

    case 'build': {
      const i = sqArg(a.sq);
      const why = whyNotBuild(G, B, actor, i);
      if (why) no(why);
      const h = G.holdings[i];
      pay(G, actor, null, houseCost(B, i), chosenNotes(G, actor, houseCost(B, i), a.notes));
      if (h.houses === 4) {
        G.bank.hotels--;
        G.bank.houses += 4;
      } else G.bank.houses--;
      h.houses++;
      log(G, h.houses === 5 ? 'buildHotel' : 'build', { pl: actor, sq: { sq: i }, m: { m: houseCost(B, i) } });
      return;
    }

    case 'sell': {
      const i = sqArg(a.sq);
      const why = whyNotSell(G, B, actor, i);
      if (why) no(why);
      const h = G.holdings[i];
      // Un hotel se cambia por 4 casas; si el banco no tiene tantas, se queda con las que haya
      // y se cobra el resto (si no, con solo hoteles no había forma de reunir dinero).
      const left = h.houses === 5 ? Math.min(4, G.bank.houses) : h.houses - 1;
      if (h.houses === 5) {
        G.bank.hotels++;
        G.bank.houses -= left;
      } else G.bank.houses++;
      const refund = Math.floor(houseCost(B, i) / 2) * (h.houses - left);
      h.houses = left;
      pay(G, null, actor, refund);
      log(G, 'sell', { pl: actor, sq: { sq: i }, m: { m: refund } });
      return;
    }

    case 'mortgage': {
      const i = sqArg(a.sq);
      const why = whyNotMortgage(G, B, actor, i);
      if (why) no(why);
      G.holdings[i].mortgaged = true;
      pay(G, null, actor, mortgageValue(B, i));
      log(G, 'mortgage', { pl: actor, sq: { sq: i }, m: { m: mortgageValue(B, i) } });
      return;
    }

    case 'unmortgage': {
      const i = sqArg(a.sq);
      const why = whyNotUnmortgage(G, B, actor, i);
      if (why) no(why);
      G.holdings[i].mortgaged = false;
      pay(G, actor, null, unmortgageCost(B, i), chosenNotes(G, actor, unmortgageCost(B, i), a.notes));
      log(G, 'unmortgage', { pl: actor, sq: { sq: i }, m: { m: unmortgageCost(B, i) } });
      return;
    }

    case 'payDebt': {
      if (ph.t !== 'debt' || ph.debts[0].debtor !== actor) no('notNow');
      const debt = ph.debts[0];
      const total = debtTotal(debt);
      if (me.cash < total) no('noCash');
      // (Los billetes elegidos, solo si se paga a uno; a varios, los elige el juego.)
      const chosen = debt.items.length === 1 ? chosenNotes(G, actor, total, a.notes) : undefined;
      for (const it of debt.items) pay(G, actor, it.to, it.amount, chosen);
      // (Lo que pidió una tarjeta ya sale en el registro con ella.)
      if (!debt.asked) log(G, 'debtPaid', { pl: actor, m: { m: total } });
      ph.debts.shift();
      afterDebt(G, B);
      return;
    }

    case 'pay': {
      if (ph.t !== 'pay' || ph.debt.debtor !== actor) no('notNow');
      // De uno en uno (pagar a cada jugador: cada pago, con su bandeja).
      const [it, ...rest] = ph.debt.items;
      pay(G, actor, it.to, it.amount, chosenNotes(G, actor, it.amount, a.notes));
      if (rest.length) G.phase = { ...ph, debt: { ...ph.debt, items: rest } };
      else resumeAfter(G, B, ph.resume);
      return;
    }

    case 'draw': {
      if (ph.t !== 'draw' || !myTurn) no('notNow');
      G.phase = { t: 'moving' };
      drawCard(G, B, actor, ph.deck);
      if ((G.phase as { t: string }).t === 'moving') finishMove(G);
      return;
    }

    case 'giveChange': {
      if (ph.t !== 'change' || ph.by !== actor) no('notNow');
      const D = B.layout.denominations;
      let notes: Notes | null;
      if (a.notes) {
        notes = cleanNotes(D, a.notes);
        if (D.some((d) => notes![d] > (me.notes[d] ?? 0)) || notesTotal(notes) !== ph.amount) no('badChange');
      } else notes = exact(D, me.notes, ph.amount);
      if (!notes) no('badChange');
      subNotes(me.notes, notes!);
      addNotes(G.players[ph.to].notes, notes!);
      me.cash = notesTotal(me.notes);
      G.players[ph.to].cash = notesTotal(G.players[ph.to].notes);
      G.fx.push({ t: 'money', from: actor, to: ph.to, amount: ph.amount, notes: notes!, isChange: true });
      G.phase = ph.resume;
      // (Si entretanto abandonó quien tenía el turno.)
      if (G.players[G.turn].out && ['roll', 'end', 'buy', 'draw', 'moving'].includes(G.phase.t)) nextTurn(G);
      return;
    }

    case 'bankrupt': {
      if (ph.t !== 'debt' || ph.debts[0].debtor !== actor) no('notNow');
      // (Solo quien no llega: si no, se podía regalar todo a otro jugador.)
      if (me.cash >= debtTotal(ph.debts[0])) no('canPay');
      const payees = new Set(ph.debts[0].items.map((it) => it.to));
      const [only] = payees;
      ph.debts.shift();
      goBankrupt(G, B, actor, payees.size === 1 && typeof only === 'number' ? only : null);
      if (!isOver(G)) afterDebt(G, B);
      return;
    }

    case 'resign': {
      // A medias de un cambio con quien abandona: la vuelta la da el banco y se sigue.
      if (ph.t === 'change' && (ph.by === actor || ph.to === actor)) {
        if (ph.to !== actor) {
          addNotes(G.players[ph.to].notes, breakdown(B.layout.denominations, ph.amount));
          G.players[ph.to].cash = notesTotal(G.players[ph.to].notes);
        }
        G.phase = ph.resume;
      }
      log(G, 'resign', { pl: actor });
      goBankrupt(G, B, actor, null);
      if (isOver(G)) return;
      const p = G.phase;
      if (p.t === 'auction') {
        // (Su puja ya no vale: los demás pujan desde cero.)
        if (p.bidder === actor) Object.assign(p, { bidder: null, high: 0 });
        if (p.order.includes(actor)) leaveAuction(G, actor);
        else checkAuction(G);
      } else if (p.t === 'order') {
        p.contenders = p.contenders.filter((i) => i !== actor);
        p.rolls[actor] = null;
        if (p.contenders.length === 0) p.contenders = activePlayers(G);
        nextOrder(G, p);
      } else if (p.t === 'pay') {
        const items = p.debt.items.filter((it) => it.to !== actor);
        if (p.debt.debtor === actor || items.length === 0) resumeAfter(G, B, p.resume);
        else p.debt.items = items;
      } else if (p.t === 'change') {
        // Se va quien tenía el turno a medias de un cambio entre otros: se da y luego pasa el turno.
      } else if (p.t === 'debt') {
        p.debts = p.debts
          .filter((d) => d.debtor !== actor)
          .map((d) => ({ ...d, items: d.items.filter((it) => it.to !== actor) }))
          .filter((d) => d.items.length > 0);
        afterDebt(G, B);
      } else if (myTurn) nextTurn(G);
      return;
    }

    case 'endTurn': {
      if (ph.t !== 'end' || !myTurn) no('notNow');
      nextTurn(G);
      return;
    }

    case 'propose': {
      if (G.trade) no('tradeOpen');
      if (!tradeTime(G)) no('notNow');
      const offer = (o: Offer): Offer => ({
        cash: Number(o?.cash ?? 0),
        squares: Array.isArray(o?.squares) ? o.squares.map(Number) : [],
        jailCards: Number(o?.jailCards ?? 0),
      });
      const t: Trade = { from: actor, to: Number(a.to), give: offer(a.give), get: offer(a.get) };
      const why = whyNotTrade(G, B, t);
      if (why) no(why);
      G.trade = t;
      if (actor === G.turn) G.offered = (G.offered ?? 0) + 1;
      log(G, 'tradeOffer', { pl: actor, to: { pl: t.to } });
      return;
    }

    case 'acceptTrade': {
      const t = G.trade;
      if (!t || t.to !== actor || !tradeTime(G)) no('notNow');
      const why = whyNotTrade(G, B, t!);
      if (why) no(why);
      swap(G, t!.from, t!.to, t!.give);
      swap(G, t!.to, t!.from, t!.get);
      G.trade = null;
      log(G, 'tradeDone', { pl: t!.from, to: { pl: t!.to } });
      return;
    }

    case 'rejectTrade':
    case 'cancelTrade': {
      const t = G.trade;
      if (!t || (a.t === 'rejectTrade' ? t.to : t.from) !== actor) no('notNow');
      // Lo rechazado se recuerda un tiempo: la IA no vuelve a pedir lo mismo enseguida.
      if (a.t === 'rejectTrade') G.declined = [...(G.declined ?? []), tradeKey(t!)].slice(-DECLINED_MAX);
      G.trade = null;
      log(G, a.t === 'rejectTrade' ? 'tradeRejected' : 'tradeCancelled', { pl: actor });
      return;
    }

    default:
      no('unknownAction');
  }
}

// --- Tirada inicial -------------------------------------------------------------

/** Cada aspirante tira los dados; empieza quien saque más (los empatados en lo más alto repiten). */
function orderRoll(G: GameState, ph: Extract<Phase, { t: 'order' }>, actor: number, rng: Rng) {
  const d: [number, number] = [die(rng), die(rng)];
  G.dice = d;
  ph.rolls[actor] = d[0] + d[1];
  log(G, 'roll', { pl: actor, a: d[0], b: d[1] });
  nextOrder(G, ph);
}

/** Le toca al siguiente aspirante que no ha tirado; si ya han tirado todos, empieza el mejor. */
function nextOrder(G: GameState, ph: Extract<Phase, { t: 'order' }>) {
  const next = ph.contenders.find((i) => ph.rolls[i] === null);
  if (next !== undefined) {
    G.turn = next;
    return;
  }
  const best = Math.max(...ph.contenders.map((i) => ph.rolls[i]!));
  const tied = ph.contenders.filter((i) => ph.rolls[i] === best);
  if (tied.length > 1) {
    ph.contenders = tied;
    for (const i of tied) ph.rolls[i] = null;
    G.turn = tied[0];
    log(G, 'orderTie', { n: best });
    return;
  }
  G.turn = tied[0];
  G.phase = { t: 'roll' };
  log(G, 'orderWinner', { pl: tied[0], n: best });
  log(G, 'turn', { pl: tied[0] });
}

// --- Movimiento y casillas ------------------------------------------------------

/** Mueve `steps` casillas y resuelve la llegada; si no queda nada pendiente, sigue el turno. */
function move(G: GameState, B: Board, p: number, steps: number) {
  G.phase = { t: 'moving' };
  advance(G, B, p, steps);
  land(G, B, p);
  if (G.phase.t === 'moving') finishMove(G);
}

function advance(G: GameState, B: Board, p: number, steps: number) {
  const pl = G.players[p];
  const n = B.squares.length;
  const to = pl.pos + steps;
  const from = pl.pos;
  pl.pos = ((to % n) + n) % n;
  G.fx.push({ t: 'move', p, from, to: pl.pos, how: steps > 0 ? 'walk' : 'back' });
  if (to >= n) collectSalary(G, B, p);
}

/** Avanza hasta la casilla `to` (siempre hacia delante: si da la vuelta, cobra la salida). */
function advanceTo(G: GameState, B: Board, p: number, to: number) {
  const pl = G.players[p];
  const from = pl.pos;
  pl.pos = to;
  G.fx.push({ t: 'move', p, from, to, how: 'walk' });
  if (to <= from) collectSalary(G, B, p);
}

function collectSalary(G: GameState, B: Board, p: number) {
  pay(G, null, p, B.layout.salary);
  log(G, 'salary', { pl: p, m: { m: B.layout.salary } });
}

function land(G: GameState, B: Board, p: number, opts: { rentFactor?: number; diceMultiplier?: number } = {}) {
  const pl = G.players[p];
  const i = pl.pos;
  const sq = B.squares[i];
  switch (sq.kind) {
    case 'property':
    case 'transit':
    case 'utility': {
      const h = G.holdings[i];
      if (h.owner === null) {
        G.phase = { t: 'buy', sq: i };
        return;
      }
      if (h.owner === p) return;
      if (h.mortgaged) {
        log(G, 'mortgagedNoRent', { sq: { sq: i } });
        return;
      }
      const rent = rentFor(G, B, i, opts);
      log(G, 'rent', { pl: p, to: { pl: h.owner }, sq: { sq: i }, m: { m: rent } });
      if (G.stats) {
        G.stats.rentIn[h.owner] += rent;
        G.stats.rentSq[i] = (G.stats.rentSq[i] ?? 0) + rent;
        if (rent > (G.stats.maxRent?.m ?? 0)) G.stats.maxRent = { from: p, to: h.owner, sq: i, m: rent };
      }
      charge(G, p, [{ to: h.owner, amount: rent }], { k: 'land' });
      return;
    }
    case 'tax':
      log(G, 'tax', { pl: p, sq: { sq: i }, m: { m: sq.amount! } });
      charge(G, p, [{ to: fineTo(G), amount: sq.amount! }], { k: 'land' });
      return;
    case 'card':
      // Modo pausado: la roba él, pulsando el mazo (jugada `draw`).
      if (holdBy === p) {
        G.phase = { t: 'draw', deck: sq.deck! };
        return;
      }
      drawCard(G, B, p, sq.deck!);
      return;
    case 'goToJail':
      sendToJail(G, B, p);
      return;
    case 'rest':
      if (G.pot > 0) {
        log(G, 'pot', { pl: p, m: { m: G.pot } });
        pay(G, 'pot', p, G.pot);
      }
      return;
    default:
      return;
  }
}

function drawCard(G: GameState, B: Board, p: number, deck: string) {
  const pile = G.decks[deck];
  const id = pile.shift()!;
  const e: CardEffect = B.cards[id].effect;
  if (e.type !== 'getOutOfJail') pile.push(id);
  G.card = { deck, id, player: p, seq: G.seq };
  log(G, 'card', { pl: p, card: { card: id } });
  const pl = G.players[p];
  const others = activePlayers(G).filter((i) => i !== p);
  switch (e.type) {
    case 'moveTo':
      advanceTo(G, B, p, B.squares.findIndex((s) => s.id === e.square));
      land(G, B, p);
      return;
    case 'moveBy':
      advance(G, B, p, e.steps);
      land(G, B, p);
      return;
    case 'nearest': {
      const n = B.squares.length;
      let j = (pl.pos + 1) % n;
      while (B.squares[j].kind !== e.kind) j = (j + 1) % n;
      advanceTo(G, B, p, j);
      land(G, B, p, { rentFactor: e.rentFactor, diceMultiplier: e.diceMultiplier });
      return;
    }
    case 'pay':
      charge(G, p, [{ to: fineTo(G), amount: e.amount }], { k: 'land' });
      return;
    case 'collect':
      pay(G, null, p, e.amount);
      return;
    case 'payEach':
      if (others.length) charge(G, p, others.map((to) => ({ to, amount: e.amount })), { k: 'land' });
      return;
    case 'collectEach': {
      const debts: Debt[] = [];
      for (const o of others) {
        // Modo pausado: cada uno te paga a su vez, eligiendo sus billetes (como una deuda).
        if (holdBy === p && G.players[o].cash >= e.amount) debts.push({ debtor: o, items: [{ to: p, amount: e.amount }], asked: true });
        else if (G.players[o].cash >= e.amount) pay(G, o, p, e.amount);
        else debts.push({ debtor: o, items: [{ to: p, amount: e.amount }] });
      }
      if (debts.length) {
        for (const d of debts) if (!d.asked) log(G, 'debt', { pl: d.debtor, m: { m: e.amount } });
        G.phase = { t: 'debt', debts, resume: { k: 'land' } };
      }
      return;
    }
    case 'repairs': {
      let total = 0;
      for (const i of ownedBy(G, p)) {
        const h = G.holdings[i].houses;
        total += h === 5 ? e.perHotel : h * e.perHouse;
      }
      if (total > 0) charge(G, p, [{ to: fineTo(G), amount: total }], { k: 'land' });
      return;
    }
    case 'goToJail':
      sendToJail(G, B, p);
      return;
    case 'getOutOfJail':
      pl.jailCards.push({ deck, id });
      return;
  }
}

function sendToJail(G: GameState, B: Board, p: number) {
  const pl = G.players[p];
  G.fx.push({ t: 'move', p, from: pl.pos, to: B.jailIndex, how: 'jump' });
  pl.pos = B.jailIndex;
  pl.inJail = true;
  pl.jailTries = 0;
  G.again = false;
  G.doubles = 0;
  log(G, 'toJail', { pl: p });
}

function leaveJail(G: GameState, p: number) {
  G.players[p].inJail = false;
  G.players[p].jailTries = 0;
}

/** Tras resolver la casilla: vuelve a tirar si sacó dobles; si no, puede gestionar y pasar. */
function finishMove(G: GameState) {
  const pl = G.players[G.turn];
  if (pl.out) return nextTurn(G);
  G.phase = G.again && !pl.inJail ? { t: 'roll' } : { t: 'end' };
}

function nextTurn(G: GameState) {
  G.offered = 0;
  G.doubles = 0;
  G.again = false;
  G.dice = null;
  const n = G.players.length;
  let next = G.turn;
  do next = (next + 1) % n;
  while (G.players[next].out);
  G.turn = next;
  G.phase = { t: 'roll' };
  log(G, 'turn', { pl: next });
  snapshot(G);
}

/** Apunta el patrimonio de cada uno (para la gráfica del final). */
function snapshot(G: GameState) {
  G.stats?.worth.push(G.players.map((pl, i) => (pl.out ? 0 : netWorth(G, i))));
}

// --- Dinero ---------------------------------------------------------------------

/** ¿Es un alquiler (se paga al dueño de la casilla en la que está), o lo pide una tarjeta? */
export const isRent = (G: GameState, B: Board, p: number, to: Payee) =>
  typeof to === 'number' && isOwnable(B, G.players[p].pos) && G.holdings[G.players[p].pos].owner === to;

const fineTo = (G: GameState): Payee => (G.rules.freeParkingPot ? 'pot' : null);
const debtTotal = (d: Debt) => d.items.reduce((s, it) => s + it.amount, 0);

/** Quien paga a mano (la jugada lo pidió con `holdPay`), mientras se aplica; si no, null. */
let holdBy: number | null = null;
/** El cambio que debe dar quien cobró de más en esta jugada (se convierte en la fase «change»). */
const owed = new WeakMap<GameState, { by: number; to: number; amount: number }>();

/** Los billetes de un valor que existe, en enteros (lo que llega de la red se limpia). */
function cleanNotes(D: number[], n: Notes): Notes {
  return Object.fromEntries(D.map((d) => [String(d), Math.max(0, Math.floor(Number(n?.[d]) || 0))]));
}

/** Los billetes que eligió quien paga, si los tiene y llegan al importe (si no, la jugada no vale). */
function chosenNotes(G: GameState, p: number, amount: number, notes?: Notes): Notes | undefined {
  if (!notes) return undefined;
  const D = getBoard(G.board).layout.denominations;
  const n = cleanNotes(D, notes);
  if (D.some((d) => n[d] > (G.players[p].notes[d] ?? 0)) || notesTotal(n) < amount) no('badNotes');
  return n;
}

/** Da el cambio sin esperar: con los billetes justos de quien cobró o, si no los tiene, cambia el banco. */
function giveChangeNow(G: GameState, by: number, to: number, amount: number) {
  const D = getBoard(G.board).layout.denominations;
  const giver = G.players[by], back = G.players[to];
  const notes = exact(D, giver.notes, amount);
  if (notes) subNotes(giver.notes, notes);
  else {
    const handed = choosePayment(D, giver.notes, amount);
    subNotes(giver.notes, handed);
    addNotes(giver.notes, breakdown(D, notesTotal(handed) - amount));
  }
  addNotes(back.notes, notes ?? breakdown(D, amount));
  giver.cash = notesTotal(giver.notes);
  back.cash = notesTotal(back.notes);
  G.fx.push({ t: 'money', from: by, to, amount, notes: notes ?? breakdown(D, amount), isChange: true });
}

/** Si `who` debe un cambio de esta jugada, lo da ya (antes de volver a pagar). */
function settleOwed(G: GameState, who: number) {
  const o = owed.get(G);
  if (!o || o.by !== who) return;
  owed.delete(G);
  giveChangeNow(G, o.by, o.to, o.amount);
}

/**
 * Mueve dinero entre jugadores, el banco (null) y el bote, con billetes de verdad (como en Hotel):
 * quien paga entrega los billetes que se pasan lo mínimo del importe y la vuelta se la da quien
 * cobra, si la tiene justa; si no, el banco (que tiene de todo) hace de cambista. El banco y el
 * bote pagan en los billetes más grandes posibles. Queda en G.fx para animarlo.
 */
function pay(G: GameState, from: Payee, to: Payee, amount: number, chosen?: Notes) {
  if (amount <= 0) return;
  const D = getBoard(G.board).layout.denominations;
  let handed: Notes;
  if (typeof from === 'number') {
    settleOwed(G, from);
    handed = chosen ?? choosePayment(D, G.players[from].notes, amount);
    subNotes(G.players[from].notes, handed);
  } else {
    if (from === 'pot') G.pot -= amount;
    handed = breakdown(D, amount);
  }
  const over = notesTotal(handed) - amount;
  let change: { from: Payee; notes: Notes; amount: number } | undefined;
  if (to === 'pot') G.pot += amount;
  else if (to !== null) addNotes(G.players[to].notes, handed);
  // Cobra otro jugador de más y tiene el cambio justo: lo devuelve él, eligiendo sus billetes
  // (fase «change» al acabar la jugada). Uno por jugada; si hubiera otro, va al momento.
  if (over > 0 && typeof from === 'number' && typeof to === 'number' && !owed.has(G) && exact(D, G.players[to].notes, over)) {
    owed.set(G, { by: to, to: from, amount: over });
    for (const p of [from, to]) G.players[p].cash = notesTotal(G.players[p].notes);
    G.fx.push({ t: 'money', from, to, amount: notesTotal(handed), notes: handed });
    return;
  }
  if (over > 0 && typeof from === 'number') {
    // La vuelta: de quien cobra si la tiene justa; si no, la da el banco.
    const own = typeof to === 'number' ? exact(D, G.players[to].notes, over) : null;
    const notes = own ?? breakdown(D, over);
    if (own) subNotes(G.players[to as number].notes, own);
    else if (typeof to === 'number') {
      // El banco cambia: se queda los billetes de más y quien cobra recibe el importe justo.
      subNotes(G.players[to].notes, handed);
      addNotes(G.players[to].notes, breakdown(D, amount));
    }
    addNotes(G.players[from].notes, notes);
    change = { from: own ? to : null, notes, amount: over };
  }
  for (const p of [from, to]) if (typeof p === 'number') G.players[p].cash = notesTotal(G.players[p].notes);
  G.fx.push({ t: 'money', from, to, amount, notes: handed, ...(change ? { change } : {}) });
}

/** Cobra a `from`; si no le llega, abre una deuda y devuelve false (la partida espera). */
function charge(G: GameState, from: number, items: Debt['items'], resume: Resume): boolean {
  const total = items.reduce((s, it) => s + it.amount, 0);
  // A mano: quien paga elige los billetes (jugada `pay`) y la partida espera.
  if (holdBy === from && G.players[from].cash >= total) {
    G.phase = { t: 'pay', debt: { debtor: from, items }, resume };
    return false;
  }
  if (G.players[from].cash >= total) {
    for (const it of items) pay(G, from, it.to, it.amount);
    return true;
  }
  log(G, 'debt', { pl: from, m: { m: total } });
  G.phase = { t: 'debt', debts: [{ debtor: from, items }], resume };
  return false;
}

/** La primera deuda ya se resolvió: la siguiente, o seguir con la partida. */
function afterDebt(G: GameState, B: Board) {
  const ph = G.phase;
  if (ph.t !== 'debt') return;
  if (ph.debts.length > 0) return;
  resumeAfter(G, B, ph.resume);
}

/** Pagado lo pendiente (deuda o pago a mano): sigue lo que se estaba haciendo. */
function resumeAfter(G: GameState, B: Board, resume: Resume) {
  if (G.players[G.turn].out) return nextTurn(G);
  if (resume.k === 'jailMove') {
    leaveJail(G, G.turn);
    move(G, B, G.turn, resume.steps);
  } else finishMove(G);
}

/** Quiebra: los edificios vuelven al banco a mitad de precio y todo pasa al acreedor (o al banco). */
function goBankrupt(G: GameState, B: Board, p: number, creditor: number | null) {
  const pl = G.players[p];
  for (const i of ownedBy(G, p)) {
    const h = G.holdings[i];
    if (h.houses > 0) {
      pay(G, null, p, Math.floor((h.houses * houseCost(B, i)) / 2));
      if (h.houses === 5) G.bank.hotels++;
      else G.bank.houses += h.houses;
      h.houses = 0;
    }
    if (creditor !== null) h.owner = creditor;
    else Object.assign(h, { owner: null, mortgaged: false });
  }
  if (creditor !== null) {
    pay(G, p, creditor, pl.cash);
    G.players[creditor].jailCards.push(...pl.jailCards);
  } else {
    pay(G, p, null, pl.cash);
    for (const c of pl.jailCards) G.decks[c.deck].push(c.id);
  }
  pl.jailCards = [];
  pl.out = true;
  pl.inJail = false;
  if (G.trade && (G.trade.from === p || G.trade.to === p)) G.trade = null;
  log(G, 'bankrupt', creditor !== null ? { pl: p, to: { pl: creditor } } : { pl: p });
  const left = activePlayers(G);
  if (left.length === 1) {
    G.winner = left[0];
    G.phase = { t: 'over' };
    log(G, 'winner', { pl: left[0] });
    snapshot(G);
  }
}

// --- Subasta --------------------------------------------------------------------

function leaveAuction(G: GameState, p: number) {
  const ph = G.phase;
  if (ph.t !== 'auction') return;
  const k = ph.order.indexOf(p);
  ph.order.splice(k, 1);
  if (k < ph.cur) ph.cur--;
  if (ph.cur >= ph.order.length) ph.cur = 0;
  if (!G.players[p].out) log(G, 'auctionPass', { pl: p });
  checkAuction(G);
}

function checkAuction(G: GameState) {
  const ph = G.phase;
  if (ph.t !== 'auction') return;
  if (ph.order.length === 0 && ph.bidder === null) {
    log(G, 'auctionNone', { sq: { sq: ph.sq } });
    return finishMove(G);
  }
  // Solo queda el mejor postor (o nadie más puede pujar: el postor se fue a la quiebra no cuenta).
  if (ph.bidder !== null && (ph.order.length === 0 || (ph.order.length === 1 && ph.order[0] === ph.bidder))) {
    const w = ph.bidder;
    if (!G.players[w].out) {
      pay(G, w, null, ph.high);
      G.holdings[ph.sq].owner = w;
      log(G, 'auctionWon', { pl: w, sq: { sq: ph.sq }, m: { m: ph.high } });
    } else log(G, 'auctionNone', { sq: { sq: ph.sq } });
    return finishMove(G);
  }
}

// --- Intercambio ------------------------------------------------------------------

function swap(G: GameState, from: number, to: number, o: Offer) {
  pay(G, from, to, o.cash);
  for (const i of o.squares) G.holdings[i].owner = to;
  G.players[to].jailCards.push(...G.players[from].jailCards.splice(0, o.jailCards));
}

// --- Registro ---------------------------------------------------------------------

function log(G: GameState, k: string, p?: Record<string, LogParam>) {
  G.log.push(p ? { k, p } : { k });
  const card = p?.card && typeof p.card === 'object' && 'card' in p.card ? p.card.card : undefined;
  const to = p?.to && typeof p.to === 'object' && 'pl' in p.to ? p.to.pl : undefined;
  G.fx.push({ t: 'ev', k, p: typeof p?.pl === 'number' ? p.pl : undefined, ...(to !== undefined ? { to } : {}), ...(card ? { card } : {}) });
}
