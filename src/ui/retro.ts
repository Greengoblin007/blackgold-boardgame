import { useSyncExternalStore } from 'react';
import { crtAvailable, startCrt, stopCrt } from './crt';

// --- Ajuste «Pantalla» (como en Hotel): normal, retro (scanlines) o CRT (toda la página por el shader)
// Se recuerda en este navegador; por defecto, normal.
// - Retro: unas líneas finas de pantalla antigua sobre todo el juego (index.css: html.scanlines).
//   Es una capa fija, sin animación: el navegador la dibuja una vez y no gasta más.
// - CRT (crt.ts): la página entera pasa por un shader de televisor antiguo, con HTML-in-Canvas
//   de Chrome. Solo Chrome/Edge de ordenador: en los demás la opción no sale, y quien la tuviera
//   elegida (de otro navegador) ve la pantalla normal.

export type Screen = 'normal' | 'retro' | 'crt';
const KEY = 'solares.screen';

let screen: Screen = (() => {
  try {
    const v = localStorage.getItem(KEY);
    return v === 'retro' ? 'retro' : v === 'crt' && crtAvailable() ? 'crt' : 'normal';
  } catch { return 'normal'; }
})();
const subs = new Set<() => void>();
const apply = () => {
  document.documentElement.classList.toggle('scanlines', screen === 'retro');
  document.documentElement.classList.toggle('crt', screen === 'crt');
  // (Si el CRT falla al arrancar, se apaga solo y vuelve la pantalla normal.)
  if (screen === 'crt') startCrt(() => setScreen('normal')); else stopCrt();
};

/** Al arrancar, para que salga ya con el efecto si estaba activado. */
export function startScreen() { apply(); }

export function setScreen(v: Screen) {
  screen = v;
  try { localStorage.setItem(KEY, v); } catch { /* sin almacenamiento */ }
  apply();
  subs.forEach((f) => f());
}
export const useScreen = () => useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => screen);
