// Ritmo de las animaciones: lento, normal o rápido (se guarda en este navegador).
// Los tiempos base están en src/engine/anim.ts (los comparten las IA del servidor).

import { useSyncExternalStore } from 'react';
import { BASE } from '../engine/anim';

export type Speed = 'slow' | 'normal' | 'fast';
const SPEED_KEY = 'solares.speed';
/** Cuánto duran las animaciones respecto a lo normal. */
const FACTOR: Record<Speed, number> = { slow: 1.5, normal: 1, fast: 0.55 };

let speed: Speed = (() => {
  try {
    const v = localStorage.getItem(SPEED_KEY);
    return v === 'slow' || v === 'fast' ? v : 'normal';
  } catch {
    return 'normal';
  }
})();

export const speedK = () => FACTOR[speed];
/**
 * Lo que de más tarda en caer la tirada que llega ahora si la acabas de lanzar con fuerza con un
 * gesto (rueda más y tarda más en asentarse), como en Hotel. Solo un rato tras tu lanzamiento:
 * las tiradas de los demás, y la tuya pulsando los dados, tardan lo de siempre.
 */
let throwExtra = 0;
let throwUntil = 0;
export function setThrowExtra(ms: number) {
  throwExtra = ms;
  throwUntil = performance.now() + 3000;
}
export const throwExtraMs = () => (typeof performance !== 'undefined' && performance.now() < throwUntil ? throwExtra : 0);

/** Lo que tarda en caer el dado. */
export const diceMs = () => BASE.dice * speedK() + throwExtraMs();

const subs = new Set<() => void>();
export function setSpeed(s: Speed) {
  speed = s;
  try {
    localStorage.setItem(SPEED_KEY, s);
  } catch {
    /* sin almacenamiento */
  }
  subs.forEach((f) => f());
}
export const useSpeed = () =>
  useSyncExternalStore(
    (f) => (subs.add(f), () => subs.delete(f)),
    () => speed,
  );

/** El sistema pide menos animaciones (accesibilidad): sin vuelos de billetes. */
export const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
