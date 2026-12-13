import { useSyncExternalStore } from 'react';

// Modo de juego de quien mira esta pantalla (se recuerda en este navegador), como en Hotel:
// - «pausado»: los pagos, el cambio, las casas y hoteles y lo que se cobra de la banca los hace
//   él a mano (bandeja de billetes, arrastrar los edificios, recoger los billetes);
// - «dinámico»: todo eso va solo y la partida corre.
// Cada jugador elige el suyo: solo cambia lo que hace él en su pantalla.

export type PlayMode = 'paused' | 'dynamic';

const KEY = 'solares.mode';

function initial(): PlayMode {
  try {
    const v = localStorage.getItem(KEY);
    if (v === 'paused' || v === 'dynamic') return v;
  } catch {
    /* sin almacenamiento */
  }
  return 'paused';
}

let mode: PlayMode = initial();
const subs = new Set<() => void>();
export const playMode = () => mode;
/** A mano (modo pausado). */
export const byHand = () => mode === 'paused';
export function setPlayMode(m: PlayMode) {
  mode = m;
  try {
    localStorage.setItem(KEY, m);
  } catch {
    /* sin almacenamiento */
  }
  subs.forEach((f) => f());
}
export const usePlayMode = () =>
  useSyncExternalStore(
    (f) => (subs.add(f), () => subs.delete(f)),
    playMode,
  );
export const useByHand = () => usePlayMode() === 'paused';
