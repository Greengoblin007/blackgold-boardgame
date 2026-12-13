import { describe, expect, it } from 'vitest';
import { BOARDS, EDITIONS, LAYOUTS, getBoard, validateBoard } from '../boards';
import { DEFAULT_RULES, actorToMove, apply, newGame, rentFor, type Action, type GameState, type Rng } from './engine';

const B = getBoard('puerto-albar');

/** Rng que da estos dados en orden (y 0 cuando se acaban). */
function dice(...ds: number[]): Rng {
  const q = ds.map((d) => (d - 0.5) / 6);
  return () => q.shift() ?? 0;
}

function game(n = 2, rules = DEFAULT_RULES): GameState {
  const G = newGame('puerto-albar', Array.from({ length: n }, (_, i) => ({ name: `P${i}`, color: i })), rules, () => 0, { order: false });
  G.turn = 0;
  return G;
}

function act(G: GameState, actor: number, a: Action, rng: Rng = () => 0): GameState {
  const r = apply(G, actor, a, rng);
  if (!r.ok) throw new Error(`${a.t}: ${r.error}`);
  return r.state;
}

describe('tableros', () => {
  it('todas las ediciones son válidas', () => {
    for (const e of EDITIONS) expect(validateBoard(e, LAYOUTS[e.layout])).toEqual([]);
  });
  it('el idioma de cada edición es suyo', () => {
    expect(BOARDS.map((b) => b.language)).toEqual(['es', 'en', 'es']);
  });
});

describe('turno', () => {
  it('tira, se mueve, compra y pasa', () => {
    let G = game();
    G = act(G, 0, { t: 'roll' }, dice(1, 2));
    expect(G.players[0].pos).toBe(3);
    expect(G.phase).toEqual({ t: 'buy', sq: 3 });
    G = act(G, 0, { t: 'buy' });
    expect(G.holdings[3].owner).toBe(0);
    expect(G.players[0].cash).toBe(1500 - 80);
    expect(G.phase.t).toBe('end');
    G = act(G, 0, { t: 'endTurn' });
    expect(G.turn).toBe(1);
  });

  it('no deja jugar fuera de turno', () => {
    const r = apply(game(), 1, { t: 'roll' }, () => 0);
    expect(r).toEqual({ ok: false, error: 'notNow' });
  });

  it('con dobles vuelve a tirar', () => {
    let G = game();
    G = act(G, 0, { t: 'roll' }, dice(3, 3));
    G = act(G, 0, { t: 'buy' });
    expect(G.phase.t).toBe('roll');
  });

  it('tres dobles mandan a la cárcel', () => {
    let G = game();
    G.players[0].pos = 21; // 23 y 25: propiedad y transporte (se rechazan), y luego a la cárcel
    const roll = (d: number) => {
      G = act(G, 0, { t: 'roll' }, dice(d, d));
      if (G.phase.t === 'buy') G = act(G, 0, { t: 'decline' });
      while (G.phase.t === 'auction') G = act(G, actorToMove(G)!, { t: 'pass' });
    };
    roll(1);
    roll(1);
    G = act(G, 0, { t: 'roll' }, dice(2, 2));
    expect(G.players[0].inJail).toBe(true);
    expect(G.players[0].pos).toBe(B.jailIndex);
    expect(G.phase.t).toBe('end');
  });

  it('pasar por la salida cobra el sueldo', () => {
    let G = game();
    G.players[0].pos = 38;
    G = act(G, 0, { t: 'roll' }, dice(2, 3));
    expect(G.players[0].pos).toBe(3);
    expect(G.players[0].cash).toBe(1500 + 200);
  });
});

describe('alquileres', () => {
  it('solar, grupo completo (doble), casas y hotel', () => {
    const G = game();
    const [a, b] = B.groupSquares.g1;
    G.holdings[a].owner = 1;
    expect(rentFor(G, B, a)).toBe(B.squares[a].rent![0]);
    G.holdings[b].owner = 1;
    expect(rentFor(G, B, a)).toBe(B.squares[a].rent![0] * 2);
    G.holdings[a].houses = 3;
    expect(rentFor(G, B, a)).toBe(B.squares[a].rent![3]);
    G.holdings[a].houses = 5;
    expect(rentFor(G, B, a)).toBe(B.squares[a].rent![5]);
  });

  it('transportes según cuántos tiene el dueño; compañías por los dados', () => {
    const G = game();
    G.holdings[5].owner = 1;
    G.holdings[15].owner = 1;
    expect(rentFor(G, B, 5)).toBe(60);
    G.holdings[12].owner = 1;
    G.dice = [3, 4];
    expect(rentFor(G, B, 12)).toBe(7 * 5);
  });

  it('se paga al caer; hipotecada no cobra', () => {
    let G = game();
    G.holdings[3].owner = 1;
    G = act(G, 0, { t: 'roll' }, dice(1, 2));
    expect(G.players[0].cash).toBe(1500 - 6);
    expect(G.players[1].cash).toBe(1500 + 6);
    let H = game();
    H.holdings[3] = { owner: 1, houses: 0, mortgaged: true };
    H = act(H, 0, { t: 'roll' }, dice(1, 2));
    expect(H.players[0].cash).toBe(1500);
  });
});

describe('construir e hipotecar', () => {
  function withGroup() {
    const G = game();
    for (const i of B.groupSquares.g2) G.holdings[i].owner = 0;
    return G;
  }

  it('solo con el grupo completo y de forma uniforme', () => {
    let G = game();
    G.holdings[6].owner = 0;
    expect(apply(G, 0, { t: 'build', sq: 6 }, () => 0)).toEqual({ ok: false, error: 'needGroup' });
    G = withGroup();
    G = act(G, 0, { t: 'build', sq: 6 });
    expect(apply(G, 0, { t: 'build', sq: 6 }, () => 0)).toEqual({ ok: false, error: 'uneven' });
    G = act(G, 0, { t: 'build', sq: 8 });
    G = act(G, 0, { t: 'build', sq: 9 });
    G = act(G, 0, { t: 'build', sq: 6 });
    expect(G.holdings[6].houses).toBe(2);
    expect(G.bank.houses).toBe(32 - 4);
  });

  it('el hotel devuelve cuatro casas al banco', () => {
    let G = withGroup();
    for (const i of B.groupSquares.g2) G.holdings[i].houses = 4;
    G.bank.houses -= 12;
    G = act(G, 0, { t: 'build', sq: 6 });
    expect(G.holdings[6].houses).toBe(5);
    expect(G.bank).toEqual({ houses: 32 - 12 + 4, hotels: 11 });
    G = act(G, 0, { t: 'sell', sq: 6 });
    expect(G.bank).toEqual({ houses: 32 - 12, hotels: 12 });
  });

  it('no se hipoteca con edificios en el grupo; deshipotecar cuesta un 10 % más', () => {
    let G = withGroup();
    G = act(G, 0, { t: 'build', sq: 6 });
    expect(apply(G, 0, { t: 'mortgage', sq: 8 }, () => 0)).toEqual({ ok: false, error: 'hasBuildings' });
    G = act(G, 0, { t: 'sell', sq: 6 });
    G = act(G, 0, { t: 'mortgage', sq: 8 });
    expect(G.players[0].cash).toBe(1500 - 50 + 25 + 55);
    G = act(G, 0, { t: 'unmortgage', sq: 8 });
    expect(G.players[0].cash).toBe(1500 - 50 + 25 + 55 - 61);
  });
});

describe('subasta', () => {
  it('quien no compra la saca a subasta y gana la puja más alta', () => {
    let G = game(3);
    G = act(G, 0, { t: 'roll' }, dice(1, 2));
    G = act(G, 0, { t: 'decline' });
    expect(G.phase.t).toBe('auction');
    expect(actorToMove(G)).toBe(0);
    G = act(G, 0, { t: 'pass' });
    G = act(G, 1, { t: 'bid', amount: 40 });
    G = act(G, 2, { t: 'bid', amount: 50 });
    expect(apply(G, 1, { t: 'bid', amount: 50 }, () => 0)).toEqual({ ok: false, error: 'bidTooLow' });
    G = act(G, 1, { t: 'pass' });
    expect(G.holdings[3].owner).toBe(2);
    expect(G.players[2].cash).toBe(1450);
    expect(G.phase.t).toBe('end');
  });

  it('si nadie puja, queda sin dueño', () => {
    let G = game();
    G = act(G, 0, { t: 'roll' }, dice(1, 2));
    G = act(G, 0, { t: 'decline' });
    G = act(G, 0, { t: 'pass' });
    G = act(G, 1, { t: 'pass' });
    expect(G.holdings[3].owner).toBe(null);
    expect(G.phase.t).toBe('end');
  });
});

describe('cárcel', () => {
  function jailed() {
    const G = game();
    Object.assign(G.players[0], { pos: B.jailIndex, inJail: true });
    return G;
  }

  it('sale con dobles y avanza', () => {
    let G = jailed();
    G = act(G, 0, { t: 'roll' }, dice(3, 3));
    expect(G.players[0].inJail).toBe(false);
    expect(G.players[0].pos).toBe(16);
    expect(G.again).toBe(false);
  });

  it('al tercer intento fallido paga la multa y avanza', () => {
    let G = jailed();
    for (let k = 0; k < 2; k++) {
      G = act(G, 0, { t: 'roll' }, dice(1, 2));
      expect(G.players[0].inJail).toBe(true);
      G = act(G, 0, { t: 'endTurn' });
      G = act(G, 1, { t: 'roll' }, dice(2, 3));
      if (G.phase.t === 'buy') G = act(G, 1, { t: 'decline' });
      while (G.phase.t === 'auction') G = act(G, actorToMove(G)!, { t: 'pass' });
      G = act(G, 1, { t: 'endTurn' });
    }
    G = act(G, 0, { t: 'roll' }, dice(1, 2));
    expect(G.players[0].inJail).toBe(false);
    expect(G.players[0].pos).toBe(13);
    expect(G.players[0].cash).toBe(1500 - 60);
  });

  it('pagar antes de tirar', () => {
    let G = jailed();
    G = act(G, 0, { t: 'payJail' });
    expect(G.players[0].inJail).toBe(false);
    expect(G.phase.t).toBe('roll');
  });
});

describe('deudas y quiebra', () => {
  it('quien no puede pagar vende, hipoteca y paga', () => {
    let G = game();
    G.holdings[39] = { owner: 1, houses: 5, mortgaged: false };
    G.holdings[37].owner = 1;
    G.holdings[1].owner = 0;
    G.players[0].cash = 100;
    G.players[0].pos = 36;
    G = act(G, 0, { t: 'roll' }, dice(1, 2));
    expect(G.phase.t).toBe('debt');
    expect(apply(G, 0, { t: 'payDebt' }, () => 0)).toEqual({ ok: false, error: 'noCash' });
    G = act(G, 0, { t: 'mortgage', sq: 1 });
    expect(apply(G, 0, { t: 'payDebt' }, () => 0)).toEqual({ ok: false, error: 'noCash' });
    G = act(G, 0, { t: 'bankrupt' });
    expect(G.players[0].out).toBe(true);
    expect(G.holdings[1].owner).toBe(1);
    expect(G.winner).toBe(1);
    expect(G.phase.t).toBe('over');
  });

  it('con tres jugadores, la partida sigue con el siguiente', () => {
    let G = game(3);
    G.holdings[39] = { owner: 2, houses: 5, mortgaged: false };
    G.players[0].cash = 10;
    G.players[0].pos = 36;
    G = act(G, 0, { t: 'roll' }, dice(1, 2));
    G = act(G, 0, { t: 'bankrupt' });
    expect(G.turn).toBe(1);
    expect(G.phase.t).toBe('roll');
    expect(G.players[2].cash).toBe(1510);
  });
});

describe('intercambios', () => {
  it('propone, acepta y se intercambian propiedades y dinero', () => {
    let G = game();
    G.holdings[1].owner = 0;
    G.holdings[3].owner = 1;
    G = act(G, 1, { t: 'propose', to: 0, give: { cash: 0, squares: [3], jailCards: 0 }, get: { cash: 100, squares: [], jailCards: 0 } });
    G = act(G, 0, { t: 'acceptTrade' });
    expect(G.holdings[3].owner).toBe(0);
    expect(G.players[0].cash).toBe(1400);
    expect(G.players[1].cash).toBe(1600);
  });

  it('no se intercambian propiedades ajenas ni con edificios', () => {
    const G = game();
    G.holdings[3].owner = 1;
    const r = apply(G, 0, { t: 'propose', to: 1, give: { cash: 0, squares: [3], jailCards: 0 }, get: { cash: 0, squares: [], jailCards: 0 } }, () => 0);
    expect(r).toEqual({ ok: false, error: 'notYours' });
  });
});

describe('tarjetas', () => {
  it('«cada jugador te paga» abre deuda al que no tiene', () => {
    let G = game(3);
    const id = 'c07';
    G.decks.council = [id, ...G.decks.council.filter((c) => c !== id)];
    G.players[2].cash = 5;
    G = act(G, 0, { t: 'roll' }, dice(3, 4));
    expect(G.card?.id).toBe(id);
    expect(G.players[0].cash).toBe(1515);
    expect(G.phase.t).toBe('debt');
    expect(actorToMove(G)).toBe(2);
    G = act(G, 2, { t: 'bankrupt' });
    expect(G.phase.t).toBe('end');
    expect(G.turn).toBe(0);
  });

  it('la tarjeta de salir de la cárcel se guarda y vuelve al mazo al usarla', () => {
    let G = game();
    G.decks.council = ['c05', ...G.decks.council.filter((c) => c !== 'c05')];
    G = act(G, 0, { t: 'roll' }, dice(3, 4));
    expect(G.players[0].jailCards).toEqual([{ deck: 'council', id: 'c05' }]);
    expect(G.decks.council).not.toContain('c05');
    Object.assign(G.players[0], { inJail: true, pos: B.jailIndex });
    G.phase = { t: 'roll' };
    G = act(G, 0, { t: 'useJailCard' });
    expect(G.decks.council.at(-1)).toBe('c05');
  });
});

describe('fuzz', () => {
  it('partidas al azar no rompen las cuentas', { timeout: 60_000 }, () => {
    for (let seed = 1; seed <= 12; seed++) {
      let s = seed;
      const rng: Rng = () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
      let G = newGame(BOARDS[seed % 2].id, [0, 1, 2, 3].map((i) => ({ name: `P${i}`, color: i })), { ...DEFAULT_RULES, freeParkingPot: seed % 3 === 0 }, rng);
      for (let n = 0; n < 2500 && G.phase.t !== 'over'; n++) {
        const who = G.trade && rng() < 0.5 ? G.trade.to : actorToMove(G)!;
        const a = randomAction(G, who, rng);
        const r = apply(G, who, a, rng);
        if (r.ok) G = r.state;
        expect(G.phase.t).not.toBe('moving');
        for (const p of G.players) expect(p.cash).toBeGreaterThanOrEqual(0);
        const built = G.holdings.reduce((h, x) => h + (x.houses < 5 ? x.houses : 0), 0);
        const hotels = G.holdings.filter((x) => x.houses === 5).length;
        expect(G.bank.houses + built).toBe(32);
        expect(G.bank.hotels + hotels).toBe(12);
        const cards = Object.values(G.decks).flat().length + G.players.reduce((k, p) => k + p.jailCards.length, 0);
        expect(cards).toBe(28);
        // El dinero de cada uno es lo que suman sus billetes, y nunca hay billetes negativos.
        for (const p of G.players) {
          expect(Object.entries(p.notes).reduce((s, [d, c]) => s + Number(d) * c, 0)).toBe(p.cash);
          for (const c of Object.values(p.notes)) expect(c).toBeGreaterThanOrEqual(0);
        }
      }
    }
  });
});

function randomAction(G: GameState, p: number, rng: Rng): Action {
  const pick = <T,>(xs: T[]) => xs[Math.floor(rng() * xs.length)];
  const mine = G.holdings.flatMap((h, i) => (h.owner === p ? [i] : []));
  const sq = mine.length ? pick(mine) : 0;
  const ph = G.phase;
  if (G.trade && G.trade.to === p) return pick<Action>([{ t: 'acceptTrade' }, { t: 'rejectTrade' }]);
  switch (ph.t) {
    case 'order':
      return { t: 'roll' };
    case 'pay':
      return pick<Action>([{ t: 'pay' }, { t: 'pay', holdPay: true }]);
    case 'draw':
      return pick<Action>([{ t: 'draw' }, { t: 'draw', holdPay: true }]);
    case 'change':
      return { t: 'giveChange' };
    case 'roll':
      return pick<Action>([{ t: 'roll' }, { t: 'roll', holdPay: true }, { t: 'payJail' }, { t: 'useJailCard' }, { t: 'build', sq }, { t: 'unmortgage', sq }]);
    case 'buy':
      return pick<Action>([{ t: 'buy' }, { t: 'buy' }, { t: 'decline' }]);
    case 'auction':
      return pick<Action>([{ t: 'bid', amount: ph.high + 1 + Math.floor(rng() * 80) }, { t: 'pass' }]);
    case 'debt':
      return pick<Action>([{ t: 'sell', sq }, { t: 'mortgage', sq }, { t: 'payDebt' }, { t: 'payDebt' }, ...(rng() < 0.1 ? [{ t: 'bankrupt' } as Action] : [])]);
    default: {
      const other = pick(G.players.map((_, i) => i).filter((i) => i !== p));
      const theirs = G.holdings.flatMap((h, i) => (h.owner === other ? [i] : []));
      return pick<Action>([
        { t: 'endTurn' }, { t: 'endTurn' }, { t: 'build', sq }, { t: 'build', sq }, { t: 'sell', sq }, { t: 'mortgage', sq }, { t: 'unmortgage', sq },
        { t: 'propose', to: other, give: { cash: 0, squares: mine.slice(0, 1), jailCards: 0 }, get: { cash: 20, squares: theirs.slice(0, 1), jailCards: 0 } },
        ...(rng() < 0.002 ? [{ t: 'resign' } as Action] : []),
      ]);
    }
  }
}

describe('IA', () => {
  it('cuatro IA terminan partidas sin acciones rechazadas', async () => {
    const { decide, pendingActor } = await import('./ai');
    let finished = 0;
    for (let seed = 1; seed <= 6; seed++) {
      let s = seed;
      const rng: Rng = () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
      let G = newGame(BOARDS[seed % 2].id, [0, 1, 2, 3].map((i) => ({ name: `IA${i}`, color: i })), DEFAULT_RULES, rng);
      for (let n = 0; n < 6000 && G.phase.t !== 'over'; n++) {
        const who = pendingActor(G)!;
        const a = decide(G, who, rng, ['normal', 'normal', 'normal', 'normal']);
        const r = apply(G, who, a, rng);
        if (!r.ok) throw new Error(`${a.t} (${JSON.stringify(a)}): ${r.error} en fase ${G.phase.t}`);
        G = r.state;
      }
      if (G.phase.t === 'over') finished++;
    }
    expect(finished).toBeGreaterThan(0);
  });
});

describe('IA: tratos', () => {
  it('pide lo que le falta para completar un grupo y no insiste tras un «no»', async () => {
    const { decide } = await import('./ai');
    let G = game();
    G.holdings[1].owner = 0; // la IA (0) tiene una de las dos del grupo g1
    G.holdings[3].owner = 1; // la persona (1), la otra
    const a = decide(G, 0, () => 0, ['normal', null]);
    expect(a.t).toBe('propose');
    if (a.t !== 'propose') return;
    expect(a.to).toBe(1);
    expect(a.get.squares).toEqual([3]);
    expect(a.give.cash).toBeGreaterThan(B.squares[3].price!);
    G = act(G, 0, a);
    G = act(G, 1, { t: 'rejectTrade' });
    // Mismo turno: ya ha hecho su oferta.
    expect(decide(G, 0, () => 0, ['normal', null]).t).toBe('roll');
    // Otro turno: no repite lo mismo que le rechazaron.
    G.offered = 0;
    expect(decide(G, 0, () => 0, ['normal', null]).t).toBe('roll');
  });

  it('a otra IA solo le propone lo que aceptaría (cambio de grupos)', async () => {
    const { decide } = await import('./ai');
    let G = game();
    // 0 tiene s01 (g1) y s06, s08 (g2); 1 tiene s03 (g1) y s09 (g2): un cambio les completa un grupo a cada uno.
    for (const i of [1, 6, 8]) G.holdings[i].owner = 0;
    for (const i of [3]) G.holdings[i].owner = 1;
    G.holdings[9].owner = 1;
    const cashOnly = decide(G, 0, () => 0, ['normal', 'normal']);
    // g2: le falta s09 (de 1); g1: le falta s03 (de 1). Sin nada que ofrecer a cambio, otra IA diría que no.
    if (cashOnly.t === 'propose') {
      G = act(G, 0, cashOnly);
      expect(decide(G, 1, () => 0, ['normal', 'normal']).t).toBe('acceptTrade');
    } else expect(cashOnly.t).toBe('roll');
  });
});

describe('IA: niveles', () => {
  it('la difícil gana a la fácil la mayoría de las veces', { timeout: 60_000 }, async () => {
    const { decide, pendingActor } = await import('./ai');
    type L = 'easy' | 'hard';
    let hardWins = 0;
    let games = 0;
    for (let seed = 1; seed <= 24; seed++) {
      let s = seed * 7919;
      const rng: Rng = () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
      // Se alternan los asientos para que no cuente quién empieza.
      const seats: L[] = seed % 2 ? ['hard', 'easy', 'hard', 'easy'] : ['easy', 'hard', 'easy', 'hard'];
      let G = newGame('puerto-albar', seats.map((_, i) => ({ name: `P${i}`, color: i })), DEFAULT_RULES, rng);
      for (let n = 0; n < 8000 && G.phase.t !== 'over'; n++) {
        const who = pendingActor(G)!;
        const r = apply(G, who, decide(G, who, rng, seats), rng);
        if (!r.ok) throw new Error(r.error);
        G = r.state;
      }
      if (G.winner === null) continue;
      games++;
      if (seats[G.winner] === 'hard') hardWins++;
    }
    expect(hardWins / games).toBeGreaterThan(0.65);
  });
});

describe('tirada inicial', () => {
  it('empieza quien saca más; los empatados en lo más alto vuelven a tirar', () => {
    let G = newGame('puerto-albar', [0, 1, 2].map((i) => ({ name: `P${i}`, color: i })), DEFAULT_RULES, () => 0);
    expect(G.phase.t).toBe('order');
    expect(actorToMove(G)).toBe(0);
    G = act(G, 0, { t: 'roll' }, dice(5, 4)); // 9
    expect(apply(G, 0, { t: 'roll' }, () => 0)).toEqual({ ok: false, error: 'notNow' });
    G = act(G, 1, { t: 'roll' }, dice(6, 3)); // 9
    G = act(G, 2, { t: 'roll' }, dice(1, 2)); // 3
    // Empate a 9 entre 0 y 1: repiten solo ellos.
    expect(G.phase).toMatchObject({ t: 'order', contenders: [0, 1] });
    expect(actorToMove(G)).toBe(0);
    G = act(G, 0, { t: 'roll' }, dice(1, 1));
    G = act(G, 1, { t: 'roll' }, dice(3, 3));
    expect(G.phase.t).toBe('roll');
    expect(G.turn).toBe(1);
    expect(G.players.every((p) => p.pos === 0)).toBe(true);
  });
});

describe('billetes', () => {
  it('cada uno empieza con el reparto del tablero', () => {
    const G = game();
    expect(G.players[0].notes).toEqual({ 500: 2, 100: 3, 50: 2, 20: 3, 10: 2, 5: 3, 1: 5 });
  });

  it('se paga con los billetes que menos se pasan y la vuelta la da quien cobra (o el banco)', () => {
    let G = game();
    G.holdings[3].owner = 1; // alquiler de 6
    G = act(G, 0, { t: 'roll' }, dice(1, 2));
    const money = G.fx.find((f) => f.t === 'money');
    expect(money).toMatchObject({ from: 0, to: 1, amount: 6 });
    // 5 + 1 justos (sin vuelta).
    expect(money && money.t === 'money' && money.notes).toMatchObject({ 5: 1, 1: 1 });
    expect(G.players[0].cash).toBe(1494);
    expect(G.players[1].cash).toBe(1506);
  });

  it('si no lo tiene justo, se pasa y le dan la vuelta', () => {
    let G = game();
    G.players[0].notes = { 500: 3, 100: 0, 50: 0, 20: 0, 10: 0, 5: 0, 1: 0 };
    G.players[0].cash = 1500;
    G = act(G, 0, { t: 'roll' }, dice(1, 2));
    G = act(G, 0, { t: 'buy' }); // 80
    const money = G.fx.find((f) => f.t === 'money');
    expect(money && money.t === 'money' && money.change).toMatchObject({ from: null, amount: 420 });
    expect(G.players[0].cash).toBe(1420);
    expect(G.players[0].notes).toMatchObject({ 500: 2, 100: 4, 20: 1 });
  });
});

describe('pagar a mano y dar el cambio', () => {
  it('con holdPay, el alquiler espera a que quien paga elija sus billetes', () => {
    let G = game();
    G.holdings[3].owner = 1; // alquiler de 6
    G = act(G, 0, { t: 'roll', holdPay: true }, dice(1, 2));
    expect(G.phase.t).toBe('pay');
    expect(actorToMove(G)).toBe(0);
    // Entrega un billete de 10: se pasa 4 y quien cobra (con cambio justo) se lo devuelve a mano.
    G = act(G, 0, { t: 'pay', notes: { 10: 1 } });
    expect(G.phase).toMatchObject({ t: 'change', by: 1, to: 0, amount: 4 });
    expect(apply(G, 1, { t: 'giveChange', notes: { 5: 1 } }, () => 0)).toEqual({ ok: false, error: 'badChange' });
    G = act(G, 1, { t: 'giveChange', notes: { 1: 4 } });
    expect(G.phase.t).toBe('end');
    expect(G.players[0].cash).toBe(1494);
    expect(G.players[1].cash).toBe(1506);
  });

  it('no se puede pagar con billetes que no se tienen o que no llegan', () => {
    let G = game();
    G = act(G, 0, { t: 'roll' }, dice(1, 2));
    expect(apply(G, 0, { t: 'buy', notes: { 50: 1 } }, () => 0)).toEqual({ ok: false, error: 'badNotes' });
    expect(apply(G, 0, { t: 'buy', notes: { 500: 9 } }, () => 0)).toEqual({ ok: false, error: 'badNotes' });
    G = act(G, 0, { t: 'buy', notes: { 50: 1, 20: 1, 10: 1 } });
    expect(G.players[0].cash).toBe(1420);
  });
});

describe('robar tarjeta a mano', () => {
  it('en modo pausado, al caer en una tarjeta se espera a que la robe', () => {
    let G = game();
    G = act(G, 0, { t: 'roll', holdPay: true }, dice(3, 4)); // casilla 7: Cofradía
    expect(G.phase).toEqual({ t: 'draw', deck: 'council' });
    expect(G.card).toBe(null);
    G = act(G, 0, { t: 'draw' });
    expect(G.card?.deck).toBe('council');
    expect(G.phase.t).not.toBe('draw');
  });

  it('modo pausado: «paga a cada jugador» se paga de uno en uno, cada uno con sus billetes', () => {
    let G = game(3);
    G.decks.fortune = ['f14', ...G.decks.fortune.filter((x) => x !== 'f14')]; // paga 40 a cada uno
    G.phase = { t: 'draw', deck: 'fortune' };
    G = act(G, 0, { t: 'draw', holdPay: true });
    expect(G.phase).toMatchObject({ t: 'pay', debt: { debtor: 0, items: [{ to: 1, amount: 40 }, { to: 2, amount: 40 }] } });
    G = act(G, 0, { t: 'pay' });
    expect(G.phase).toMatchObject({ t: 'pay', debt: { items: [{ to: 2, amount: 40 }] } });
    G = act(G, 0, { t: 'pay' });
    expect(G.phase.t).not.toBe('pay');
    expect(G.players.map((p) => p.cash)).toEqual([1420, 1540, 1540]);
  });

  it('modo pausado: con «cada jugador te paga», los demás pagan a su vez con sus billetes', () => {
    let G = game(3);
    G.decks.council = ['c07', ...G.decks.council.filter((x) => x !== 'c07')]; // te pagan 15 cada uno
    G.phase = { t: 'draw', deck: 'council' };
    G = act(G, 0, { t: 'draw', holdPay: true });
    expect(G.phase).toMatchObject({ t: 'debt', debts: [{ debtor: 1, asked: true }, { debtor: 2, asked: true }] });
    expect(actorToMove(G)).toBe(1);
    G = act(G, 1, { t: 'payDebt', notes: { 10: 1, 5: 1 } });
    expect(actorToMove(G)).toBe(2);
    G = act(G, 2, { t: 'payDebt' });
    expect(G.phase.t).not.toBe('debt');
    expect(G.players.map((p) => p.cash)).toEqual([1530, 1485, 1485]);
    expect(G.log.some((l) => l.k === 'debt' || l.k === 'debtPaid')).toBe(false);
  });

  it('sin holdPay, se roba sola', () => {
    let G = game();
    G = act(G, 0, { t: 'roll' }, dice(3, 4));
    expect(G.card?.deck).toBe('council');
  });
});

describe('jugadas a destiempo', () => {
  const none = { cash: 0, squares: [], jailCards: 0 };

  it('con un trato sobre la mesa, la partida espera la respuesta', () => {
    let G = game();
    G = act(G, 1, { t: 'propose', to: 0, give: none, get: { ...none, cash: 1400 } });
    expect(apply(G, 0, { t: 'roll' }, () => 0)).toEqual({ ok: false, error: 'tradeOpen' });
    G = act(G, 0, { t: 'rejectTrade' });
    G = act(G, 0, { t: 'roll' }, dice(1, 2));
    expect(G.phase.t).toBe('buy');
  });

  it('si abandona alguien en la tirada inicial, siguen los demás', () => {
    let G = newGame('puerto-albar', [0, 1, 2].map((i) => ({ name: `P${i}`, color: i })), DEFAULT_RULES, () => 0);
    G = act(G, G.turn, { t: 'roll' }, dice(6, 6));
    const next = G.turn, last = (G.turn + 1) % 3;
    G = act(G, last, { t: 'resign' });
    G = act(G, next, { t: 'roll' }, dice(1, 1));
    expect(G.phase.t).toBe('roll');
    expect(G.players[G.turn].out).toBe(false);
  });

  it('si abandona quien iba a cobrar, no se le paga', () => {
    let G = game(3);
    G.holdings[3].owner = 1;
    G = act(G, 0, { t: 'roll', holdPay: true }, dice(1, 2));
    expect(G.phase.t).toBe('pay');
    G = act(G, 1, { t: 'resign' });
    expect(G.phase.t).toBe('end');
    expect(G.players[0].cash).toBe(1500);
  });

  it('la puja de quien abandona ya no cuenta', () => {
    let G = game(3);
    G = act(G, 0, { t: 'roll' }, dice(1, 2));
    G = act(G, 0, { t: 'decline' });
    G = act(G, 0, { t: 'bid', amount: 1400 });
    G = act(G, 0, { t: 'resign' });
    expect(G.phase).toMatchObject({ t: 'auction', high: 0, bidder: null });
    G = act(G, actorToMove(G)!, { t: 'bid', amount: 100 });
  });

  it('solo se declara la quiebra si no llega el dinero', () => {
    const G = game();
    G.phase = { t: 'debt', debts: [{ debtor: 0, items: [{ to: 1, amount: 10 }] }], resume: { k: 'land' } };
    expect(apply(G, 0, { t: 'bankrupt' }, () => 0)).toEqual({ ok: false, error: 'canPay' });
  });

  it('un hotel se vende aunque el banco tenga pocas casas: se queda con las que haya', () => {
    let G = game();
    for (const i of B.groupSquares.g2) Object.assign(G.holdings[i], { owner: 0, houses: 5 });
    G.bank = { houses: 2, hotels: G.bank.hotels - 3 };
    const cash = G.players[0].cash;
    G = act(G, 0, { t: 'sell', sq: 6 });
    expect(G.holdings[6].houses).toBe(2);
    expect(G.bank.houses).toBe(0);
    expect(G.players[0].cash).toBe(cash + 3 * Math.floor(B.groups.g2.houseCost / 2));
  });
});
