// La partida local se guarda en este navegador a cada jugada: si se recarga la página o se
// vuelve al menú, se puede continuar donde se dejó. (Online no hace falta: la tiene el servidor.)

import type { Seats } from '../engine/ai';
import type { GameState } from '../engine/engine';
import { isBoardId } from '../boards';

const KEY = 'solares.local';

export interface SavedGame {
  G: GameState;
  bots: Seats;
  /** Cuándo se guardó (para decir «hace un rato»). */
  at: number;
}

export function loadGame(): SavedGame | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const s = JSON.parse(raw) as SavedGame;
    // Una partida acabada, o de una versión que ya no encaja, no se ofrece.
    if (s?.G?.v !== 1 || !s.G.players?.length || !isBoardId(s.G.board) || s.G.phase?.t === 'over' || !Array.isArray(s.bots)) return null;
    return s;
  } catch {
    return null;
  }
}

export function saveGame(G: GameState, bots: Seats) {
  try {
    if (G.phase.t === 'over') localStorage.removeItem(KEY);
    // (Sin las animaciones de la última jugada: al volver, se pinta tal cual.)
    else localStorage.setItem(KEY, JSON.stringify({ G: { ...G, fx: [] }, bots, at: Date.now() }));
  } catch {
    /* sin almacenamiento, o lleno: la partida sigue, solo que no se guarda */
  }
}

export function clearGame() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* sin almacenamiento */
  }
}
