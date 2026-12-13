// Historial de partidas terminadas, guardado en este navegador (localStorage), como en Hotel.

import { getBoard } from '../boards';
import type { Seats } from '../engine/ai';
import { PLAYER_COLORS, netWorth, type GameState } from '../engine/engine';

export interface GamePlayerRecord {
  name: string;
  color: string;
  bot: boolean;
  won: boolean;
  worth: number;
  /** Alquileres cobrados en la partida. */
  rentIn: number;
}

export interface GameRecord {
  id: string;
  at: number;
  mode: 'local' | 'online';
  turns: number;
  players: GamePlayerRecord[];
  /** El alquiler más caro que se pagó. */
  maxRent: { payer: string; owner: string; square: string; amount: number } | null;
}

const KEY = 'solares.history';
const MAX = 100;

export function loadHistory(): GameRecord[] {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    // Lo guardado puede estar corrupto: se quedan solo las partidas con la forma esperada.
    if (!Array.isArray(list)) return [];
    return list.filter((g): g is GameRecord => !!g && typeof g === 'object' && typeof g.id === 'string' && typeof g.at === 'number'
      && Array.isArray(g.players) && g.players.every((p: unknown) => !!p && typeof p === 'object' && typeof (p as GamePlayerRecord).name === 'string'));
  } catch {
    return [];
  }
}

export function clearHistory() {
  try { localStorage.removeItem(KEY); } catch { /* sin almacenamiento */ }
}

/** Apunta la partida terminada (una sola vez por partida). */
export function recordGame(G: GameState, mode: 'local' | 'online', bots: Seats) {
  try { record(G, mode, bots); } catch { /* el historial nunca tumba la partida */ }
}

function record(G: GameState, mode: 'local' | 'online', bots: Seats) {
  if (G.phase.t !== 'over') return;
  // (Las partidas de antes no tienen id: se identifican por quién jugó y cómo acabó.)
  const id = G.id ?? `${G.board}:${G.players.map((p) => p.name).join(',')}:${G.seq}`;
  const list = loadHistory();
  if (list.some((g) => g.id === id)) return;
  const B = getBoard(G.board);
  const st = G.stats;
  const big = st?.maxRent;
  const rec: GameRecord = {
    id,
    at: Date.now(),
    mode,
    turns: Math.max(1, (st?.worth.length ?? 1) - 1),
    players: G.players.map((p, i) => ({
      name: p.name, color: PLAYER_COLORS[p.color], bot: !!bots[i], won: i === G.winner, worth: netWorth(G, i), rentIn: st?.rentIn[i] ?? 0,
    })),
    maxRent: big ? { payer: G.players[big.from].name, owner: G.players[big.to].name, square: B.squares[big.sq].name, amount: big.m } : null,
  };
  try { localStorage.setItem(KEY, JSON.stringify([rec, ...list].slice(0, MAX))); } catch { /* sin almacenamiento */ }
}

export interface PlayerTotals {
  name: string;
  color: string;
  bot: boolean;
  games: number;
  wins: number;
  rentIn: number;
  bestWorth: number;
}

/** Totales por jugador (por nombre, sin distinguir mayúsculas; las IA aparte). */
export function totals(list: GameRecord[]): PlayerTotals[] {
  const by = new Map<string, PlayerTotals>();
  for (const g of list) {
    for (const p of g.players) {
      const k = `${p.bot ? 'ia:' : ''}${p.name.trim().toLowerCase()}`;
      const t = by.get(k) ?? { name: p.name, color: p.color, bot: p.bot, games: 0, wins: 0, rentIn: 0, bestWorth: 0 };
      t.games++;
      if (p.won) t.wins++;
      t.rentIn += p.rentIn;
      t.bestWorth = Math.max(t.bestWorth, p.worth);
      by.set(k, t);
    }
  }
  return [...by.values()].sort((a, b) => b.wins - a.wins || b.wins / b.games - a.wins / a.games || b.games - a.games);
}
