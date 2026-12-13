// Tras cada acción, la interfaz no se adelanta a lo que se ve: mientras ruedan los dados y
// avanzan las fichas se sigue enseñando el estado anterior (dinero, registro, botones), y
// después vuelan los billetes y suenan los efectos. Todo sale de G.fx (engine/anim.ts).
// Funciona igual en local y online: solo hace falta que lleguen las acciones de una en una.

import { useEffect, useRef, useState } from 'react';
import { hops, timeline } from '../engine/anim';
import type { Seats } from '../engine/ai';
import { ownsGroup, type Fx, type GameState, type Payee } from '../engine/engine';
import { getBoard } from '../boards';
import { BASE } from '../engine/anim';
import type { Notes } from '../engine/wallet';
import { sfx } from './sound';
import { reducedMotion, speedK, throwExtraMs } from './timing';

export interface Flight {
  id: number;
  from: Payee;
  to: Payee;
  amount: number;
  /** Los billetes que vuelan. */
  notes: Notes;
  /** Es la vuelta de un pago. */
  change?: boolean;
  ms: number;
}

/** Dinero de la banca que espera en ella a que lo recojas (modo pausado). */
export interface Pickup {
  id: number;
  p: number;
  amount: number;
  notes: Notes;
  /** Ya va volando hacia ti (aún no ha llegado). */
  flying?: boolean;
}

/** Una tarjeta robada que se enseña: sale de su mazo, se da la vuelta y va a su sitio. */
export interface CardShow {
  id: number;
  card: string;
  player: number;
  ms: number;
}

export interface Stamp {
  id: number;
  kind: 'turn' | 'jail' | 'bankrupt' | 'win' | 'event';
  player: number;
  /** De un rótulo de evento («¡OH NO!», «¡A COBRAR!»…): su texto (clave de i18n) y si es bueno o malo. */
  text?: StampText;
  good?: boolean;
}

/** Rótulos de evento (como en Hotel): lo que te afecta a ti, estampado en el centro. */
export type StampText = 'stampStart' | 'stampOhNo' | 'stampPayday' | 'stampSold' | 'stampGroup' | 'stampFree' | 'stampChange';

export interface DiceRoll {
  values: [number, number];
  seq: number;
  ms: number;
}

/** Sonido de cada entrada del registro (el dinero y los movimientos suenan aparte). */
const EV_SOUND: Record<string, () => void> = {
  build: () => sfx.build(),
  buildHotel: () => sfx.rise(),
  sell: () => sfx.demolish(),
  mortgage: () => sfx.notes(3),
  unmortgage: () => sfx.notes(3),
  card: () => sfx.note(),
  auctionStart: () => sfx.gavel(),
  bid: () => sfx.bid(),
  auctionWon: () => sfx.gavel(),
  debt: () => sfx.debt(),
  tradeOffer: () => sfx.chat(),
  tradeDone: () => sfx.stampGood(),
  tradeRejected: () => sfx.denied(),
  jailDoubles: () => sfx.free(),
  jailCard: () => sfx.free(),
};

let ids = 0;

/**
 * El dinero va con los billetes (como en Hotel): lo que se cobra no se suma en la ficha hasta
 * que le llegan, y lo que se paga no se resta hasta que salen. Esto es lo que hay que sumar a
 * cada jugador mientras tanto: al empezar la jugada, todos sus pagos y cobros, deshechos.
 */
function heldFrom(G: GameState): number[] {
  const held = G.players.map(() => 0);
  for (const f of G.fx ?? []) {
    if (f.t !== 'money') continue;
    if (typeof f.from === 'number') held[f.from] += f.amount;
    if (typeof f.to === 'number') held[f.to] -= f.amount;
  }
  return held;
}

/** Lo que se ve cada rótulo y el respiro entre uno y el siguiente. */
const STAMP_MS = 1900;
const STAMP_GAP_MS = 150;
/** Cada cuánto vuelve el rótulo del turno mientras no tiras. */
const TURN_REPEAT_MS = 10_000;

export function useAnimation(state: GameState, me: number | null, bots: Seats, pickupFor?: (p: number) => boolean) {
  const pickupRef = useRef(pickupFor);
  pickupRef.current = pickupFor;
  const prev = useRef<GameState | null>(null);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const [from, setFrom] = useState<GameState | null>(null);
  const [busy, setBusy] = useState(false);
  const [tokens, setTokens] = useState<number[]>(() => state.players.map((p) => p.pos));
  /** Lo que dura el salto de ficha en curso (la transición de la capa de fichas). */
  const [hopMs, setHopMs] = useState(0);
  const [dice, setDice] = useState<DiceRoll | null>(() => (state.dice ? { values: state.dice, seq: state.seq, ms: 0 } : null));
  const [flights, setFlights] = useState<Flight[]>([]);
  const [stamps, setStamps] = useState<Stamp[]>([]);
  const [held, setHeld] = useState<number[]>(() => state.players.map(() => 0));
  /** El estado de antes de la jugada, mientras dura (sus billetes, para quien aún no ha pagado o cobrado). */
  const [before, setBefore] = useState<GameState | null>(null);
  const [cards, setCards] = useState<CardShow[]>([]);
  const [pickups, setPickups] = useState<Pickup[]>([]);
  const pickupsRef = useRef(pickups);
  pickupsRef.current = pickups;
  /** Recoges lo que te espera en la banca: vuela hasta ti (y hasta que llega, no lo tienes). */
  const collect = (id: number) => {
    const c = pickupsRef.current.find((x) => x.id === id);
    if (!c || c.flying) return;
    const ms = BASE.flight * (reducedMotion() ? 0.01 : speedK());
    const fl: Flight = { id: ++ids, from: null, to: c.p, amount: c.amount, notes: c.notes, ms };
    setPickups((xs) => xs.map((x) => (x.id === id ? { ...x, flying: true } : x)));
    setFlights((xs) => [...xs, fl]);
    sfx.notes(3);
    setTimeout(() => { setPickups((xs) => xs.filter((x) => x.id !== id)); sfx.notes(2); }, ms * 0.88);
    setTimeout(() => setFlights((xs) => xs.filter((x) => x !== fl)), ms + 50);
  };

  useEffect(() => () => timers.current.forEach(clearTimeout), []);

  /** Jugada cuyo rótulo de turno ya ha salido (no se repite aunque el estado se vuelva a pintar). */
  const stampedSeq = useRef(-1);
  /** Cuándo queda libre el centro de la pantalla para el siguiente rótulo. */
  const stampFree = useRef(0);
  /** Los rótulos, en fila (como en Hotel): cada uno espera a que acabe el anterior, para que no
   *  se tapen. Si ya hay dos esperando, el nuevo no sale (llegaría tarde y sin venir a cuento). */
  const stamp = (kind: Stamp['kind'], player: number, text?: StampText, good?: boolean) => {
    const s = { id: ++ids, kind, player, text, good };
    const ms = STAMP_MS * speedK(), now = performance.now();
    const wait = Math.max(0, stampFree.current - now);
    if (wait > 2 * (ms + STAMP_GAP_MS)) return;
    stampFree.current = now + wait + ms + STAMP_GAP_MS;
    // (Con sus propios temporizadores: no se cancelan si llega otra jugada.)
    setTimeout(() => setStamps((xs) => [...xs, s]), wait);
    setTimeout(() => setStamps((xs) => xs.filter((x) => x !== s)), wait + ms);
  };
  /** Quien juega en esta pantalla (online, tú; en local, cualquier persona, no las IA). */
  const isYou = (i: number) => !bots[i] && (me === null || me === i);

  // Si te toca tirar y no tiras, el rótulo del turno vuelve cada 10 s (como en Hotel), por si
  // no te habías enterado. (No con la pestaña escondida, ni mientras se ve una jugada.)
  const toRoll = (state.phase.t === 'roll' || (state.phase.t === 'order' && state.phase.rolls[state.turn] === null))
    && !state.trade && isYou(state.turn);
  useEffect(() => {
    if (!toRoll || busy) return;
    const t = setInterval(() => { if (!document.hidden) stamp('turn', state.turn); }, TURN_REPEAT_MS);
    return () => clearInterval(t);
  }, [toRoll, busy, state.seq]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const p = prev.current;
    // El mismo estado otra vez (online llega una copia nueva con cada mensaje de la sala; en
    // desarrollo, React monta la pantalla dos veces): ya se está viendo, no se vuelve a animar.
    if (p && p.seq === state.seq && p.board === state.board) {
      prev.current = state;
      return;
    }
    prev.current = state;
    // Lo que esperaba en la banca sigue ahí mientras sea tu turno (lo recoges tú); si el turno
    // ya es de otro, se recoge solo.
    pickupsRef.current.forEach((c) => { if (c.p !== state.turn) collect(c.id); });
    timers.current.forEach(clearTimeout);
    timers.current = [];
    const later = (ms: number, f: () => void) => timers.current.push(setTimeout(f, ms));
    /** Quitar de la pantalla lo que ya se ha visto (rótulos, fajos): con su propio temporizador,
     *  que no se cancela si llega otra jugada (si no, se quedaban y el rótulo salía otra vez). */
    const clearAfter = (ms: number, f: () => void) => { setTimeout(f, ms); };
    const finish = () => {
      setFrom(null);
      setBusy(false);
      setHeld(state.players.map(() => 0));
      setBefore(null);
      setTokens(state.players.map((q) => q.pos));
      // Empieza un turno: rótulo para quien le toca (online, solo el tuyo; en local, el de cada persona).
      const turn = state.fx?.find((f) => f.t === 'ev' && f.k === 'turn');
      // También al principio, en la tirada para ver quién empieza: a quien le toca tirar (y en
      // los desempates, otra vez).
      const ph = state.phase;
      const toRoll = ph.t === 'order' && ph.rolls[state.turn] === null;
      if ((turn || toRoll) && ph.t !== 'over' && isYou(state.turn) && stampedSeq.current !== state.seq) {
        stampedSeq.current = state.seq;
        stamp('turn', state.turn);
      }
      // Te han pagado de más: te toca devolver el cambio.
      if (ph.t === 'change' && p?.phase.t !== 'change' && isYou(ph.by)) stamp('event', ph.by, 'stampChange', false);
    };

    // Solo se anima la acción siguiente a la que se veía; un salto (cargar, reconectar) se pinta tal cual.
    if (!p || state.seq !== p.seq + 1 || p.board !== state.board) {
      finish();
      if (state.dice) setDice({ values: state.dice, seq: state.seq, ms: 0 });
      return;
    }
    const k = reducedMotion() ? 0.01 : speedK();
    const { steps, moved, total } = timeline(state.fx ?? [], k, throwExtraMs());
    if (total === 0) return finish();

    setFrom(moved > 0 ? p : null);
    setBusy(true);
    setHeld(heldFrom(state));
    setBefore(p);
    setTokens(p.players.map((q) => q.pos));
    for (const s of steps) later(s.at, () => run(s.fx, s.ms));
    later(moved, () => {
      setFrom(null);
      setTokens(state.players.map((q) => q.pos));
    });
    later(total, finish);

    function run(f: Fx, ms: number) {
      if (f.t === 'ev') {
        if (f.k === 'roll' && state.dice) {
          setDice({ values: state.dice, seq: state.seq, ms });
          sfx.dice();
        } else if (f.k === 'toJail') stamp('jail', f.p!);
        else if (f.k === 'orderWinner') stamp('event', f.p!, 'stampStart', true);
        else if (f.k === 'rent') {
          // Caes en lo de un rival / un rival cae en lo tuyo.
          if (isYou(f.p!)) stamp('event', f.p!, 'stampOhNo', false);
          else if (f.to !== undefined && isYou(f.to)) stamp('event', f.to, 'stampPayday', true);
        } else if (f.k === 'jailDoubles' || f.k === 'jailPaid' || f.k === 'jailCard') {
          if (isYou(f.p!)) stamp('event', f.p!, 'stampFree', true);
        } else if (f.k === 'buy' || f.k === 'auctionWon' || f.k === 'tradeDone') {
          // Completas un barrio (todas las calles de un color); si no, ganar una subasta.
          const B = getBoard(state.board);
          const done = p && state.players.findIndex((_, i) => isYou(i) && Object.keys(B.groupSquares).some((g) => B.squares[B.groupSquares[g][0]].kind === 'property' && ownsGroup(state, B, i, g) && !ownsGroup(p, B, i, g)));
          if (done !== undefined && done !== null && done >= 0) stamp('event', done, 'stampGroup', true);
          else if (f.k === 'auctionWon' && isYou(f.p!)) stamp('event', f.p!, 'stampSold', true);
        }
        else if (f.k === 'bankrupt') {
          stamp('bankrupt', f.p!);
          sfx.bankrupt();
        } else if (f.k === 'winner') {
          later(900 * k, () => {
            stamp('win', f.p!);
            sfx.win();
          });
        } else if (f.k === 'card' && f.card) {
          const c: CardShow = { id: ++ids, card: f.card, player: f.p!, ms };
          setCards((xs) => [...xs, c]);
          // (Con su propio temporizador: los de la jugada se cancelan si llega otra antes, y la
          // tarjeta se quedaba para siempre en mitad del tablero.)
          setTimeout(() => setCards((xs) => xs.filter((x) => x !== c)), ms + 700 * k + 200);
          EV_SOUND.card();
        } else EV_SOUND[f.k]?.();
      } else if (f.t === 'move') {
        // Casilla a casilla: cada salto empieza al acabar el anterior y suena al tocar el suelo.
        // (A la cárcel va de un solo salto largo; su rótulo ya suena.)
        const n = f.how === 'jump' ? 1 : hops(f);
        const step = ms / n;
        for (let i = 1; i <= n; i++) {
          later(step * (i - 1), () => {
            setHopMs(step);
            setTokens((ts) => {
              const next = [...ts];
              next[f.p] = f.how === 'jump' ? f.to : (((ts[f.p] + (f.how === 'walk' ? 1 : -1)) % 40) + 40) % 40;
              return next;
            });
          });
          if (f.how !== 'jump') later(step * i - 20, () => (i === n ? sfx.land() : sfx.hop(i)));
        }
        // Si acaba en una ruta de petroleros, suena la sirena del barco.
        if (getBoard(state.board).squares[f.to]?.kind === 'transit') later(ms + 60, () => sfx.horn());
      } else {
        // Modo pausado: lo que te da la banca se queda en ella hasta que lo recojas.
        if (f.from === null && typeof f.to === 'number' && !f.change && pickupRef.current?.(f.to)) {
          const to = f.to;
          setPickups((xs) => [...xs, { id: ++ids, p: to, amount: f.amount, notes: f.notes }]);
          setHeld((h) => h.map((x, i) => (i === to ? x + f.amount : x)));
          sfx.notes(2);
          return;
        }
        // Con vuelta, el fajo va algo más deprisa y la vuelta sale cuando va por la mitad.
        const main = f.change ? ms / (1 + BASE.change) : ms;
        const fl: Flight = { id: ++ids, from: f.from, to: f.to, amount: f.amount, notes: f.notes, ms: main };
        if (f.change) {
          const ch = f.change;
          const back: Flight = { id: ++ids, from: ch.from, to: f.from, amount: ch.amount, notes: ch.notes, change: true, ms: main * 0.8 };
          later(main * 0.6, () => setFlights((xs) => [...xs, back]));
          clearAfter(main * 1.45, () => setFlights((xs) => xs.filter((x) => x !== back)));
        }
        const adjust = (who: Payee, d: number) => typeof who === 'number' && setHeld((h) => h.map((x, i) => (i === who ? x + d : x)));
        // Quien paga lo ve salir al despegar el fajo; quien cobra, al llegarle.
        setFlights((xs) => [...xs, fl]);
        adjust(f.from, -f.amount);
        sfx.notes(3);
        later(main * 0.88, () => {
          adjust(f.to, f.amount);
          sfx.notes(2);
        });
        clearAfter(main + 50, () => setFlights((xs) => xs.filter((x) => x !== fl)));
      }
    }
  }, [state]); // eslint-disable-line react-hooks/exhaustive-deps

  const p0 = prev.current;
  const fresh = !!p0 && p0 !== state && state.seq === p0.seq + 1 && p0.board === state.board && !reducedMotion();
  return {
    /** Lo que hay que pintar: el estado anterior mientras ruedan los dados y avanzan las fichas. */
    view: from ?? (fresh && timeline(state.fx ?? []).moved > 0 ? p0! : state),
    /** Mientras dura la animación no se puede jugar. */
    busy,
    tokens: tokens.length === state.players.length ? tokens : state.players.map((p) => p.pos),
    hopMs,
    /** El estado de antes de la jugada mientras dura (null si no hay ninguna en curso). */
    before: fresh ? p0 : before,
    cards,
    /** Lo que sumar al dinero de cada jugador (billetes aún por salir o por llegar). Recién llegada
     *  una jugada, antes de que corra el efecto, ya se calcula: si no, el dinero nuevo asomaría un instante. */
    held: fresh ? heldFrom(state) : held.length === state.players.length ? held : state.players.map(() => 0),
    dice,
    flights,
    stamps,
    /** Lo que espera en la banca a que lo recojan, y recogerlo. */
    pickups,
    collect,
  };
}
