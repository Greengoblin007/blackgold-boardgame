// Música de fondo con temas grabados (vaporwave de Pixabay, licencia de Pixabay: uso libre en
// el juego, sin obligación de dar crédito; no se pueden repartir sueltos). Están en
// public/music/, recodificados a 112 kbps y con el volumen igualado (ffmpeg -af
// loudnorm=I=-20:TP=-2:LRA=11 -b:a 112k). Suenan en orden aleatorio, sin repetir hasta acabar la lista, con un
// fundido entre uno y otro. Van por el mismo bus de música que la generada (music.ts).

import { audioCore } from './sound';

/** Los temas, con su autor (para los créditos). */
export const TRACKS = [
  { file: '01-exploring.mp3', title: 'Exploring Vaporwave', author: 'catch22music' },
  { file: '02-mystical.mp3', title: 'Mystical Vaporwave', author: 'catch22music' },
  { file: '03-tranquil.mp3', title: 'Tranquil Vaporwave', author: 'catch22music' },
  { file: '04-joyful.mp3', title: 'Joyful Vaporwave', author: 'catch22music' },
  { file: '05-determined.mp3', title: 'Determined Vaporwave', author: 'catch22music' },
  { file: '06-lavender-clouds.mp3', title: 'Lavender Clouds', author: 'ToiletPlungerStudios' },
  { file: '07-vaporwave.mp3', title: 'Vaporwave', author: 'Bransboynd' },
  { file: '08-ocean-night.mp3', title: 'Ocean Night', author: 'Pixelmaniaxx' },
  { file: '09-vaporwave-synthwave.mp3', title: 'Vaporwave Synthwave', author: 'kornevmusic' },
] as const;

/** Volumen de los temas (ya igualados entre sí), parecido al de la música generada. */
const VOLUME = 0.55;
/** Fundido al empezar y al acabar cada tema (segundos). */
const FADE = 2.5;

let gain: GainNode | null = null;
let current: HTMLAudioElement | null = null;
let queue: number[] = [];
let last = -1;
let playing = false;
let ducked = false;

const level = () => (ducked ? VOLUME * 0.3 : VOLUME);

/** El siguiente tema: barajados, sin repetir hasta acabar la lista (ni el último al rebarajar). */
function nextIndex() {
  if (!queue.length) {
    queue = TRACKS.map((_, i) => i).sort(() => Math.random() - 0.5);
    if (queue[0] === last && queue.length > 1) queue.push(queue.shift()!);
  }
  last = queue.shift()!;
  return last;
}

function playNext() {
  const core = audioCore();
  if (!core || !playing) return;
  const { ctx, musicBus } = core;
  if (!gain) { gain = ctx.createGain(); gain.gain.value = 0; gain.connect(musicBus); }
  const el = new Audio(`/music/${TRACKS[nextIndex()].file}`);
  el.preload = 'auto';
  // (Por Web Audio: así pasa por el bus de música, como la generada.)
  const src = ctx.createMediaElementSource(el);
  src.connect(gain);
  current = el;
  // Fundido de salida al final de cada tema y, al acabar, el siguiente.
  el.addEventListener('timeupdate', () => {
    if (el !== current || !gain || !el.duration) return;
    if (el.duration - el.currentTime < FADE && !el.dataset.fading) {
      el.dataset.fading = '1';
      const t = ctx.currentTime;
      gain.gain.cancelScheduledValues(t);
      gain.gain.setValueAtTime(gain.gain.value, t);
      gain.gain.linearRampToValueAtTime(0, t + FADE);
    }
  });
  el.addEventListener('ended', () => { if (el === current) { src.disconnect(); playNext(); } });
  // Si un tema no carga, se pasa al siguiente (sin quedarse en silencio).
  el.addEventListener('error', () => { if (el === current) { src.disconnect(); setTimeout(playNext, 1000); } });
  void el.play().then(() => {
    if (el !== current || !gain) return;
    const t = ctx.currentTime;
    gain.gain.cancelScheduledValues(t);
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(level(), t + FADE);
  }).catch(() => retryOnGesture(el));
}

/**
 * Si el navegador no dejó reproducir (en el móvil, hasta que se levanta el dedo de la pantalla;
 * o si la página quedó en segundo plano), se reintenta con el siguiente toque o tecla.
 */
function retryOnGesture(el: HTMLAudioElement) {
  const events = ['touchend', 'click', 'keydown'] as const;
  const again = () => {
    events.forEach((t) => window.removeEventListener(t, again, true));
    if (el !== current || !playing) return;
    const core = audioCore(); // (reanuda el contexto de audio, también en un gesto)
    void el.play().then(() => {
      if (el !== current || !gain || !core) return;
      const t = core.ctx.currentTime;
      gain.gain.cancelScheduledValues(t);
      gain.gain.setValueAtTime(0, t);
      gain.gain.linearRampToValueAtTime(level(), t + FADE);
    }).catch(() => retryOnGesture(el));
  };
  events.forEach((t) => window.addEventListener(t, again, true));
}

export function startTracks() {
  if (playing) return;
  playing = true;
  playNext();
}

export function stopTracks() {
  if (!playing) return;
  playing = false;
  const core = audioCore();
  const el = current;
  current = null;
  if (!core || !gain || !el) { el?.pause(); return; }
  const t = core.ctx.currentTime;
  gain.gain.cancelScheduledValues(t);
  gain.gain.setValueAtTime(gain.gain.value, t);
  gain.gain.linearRampToValueAtTime(0, t + 1);
  setTimeout(() => el.pause(), 1100);
}

/** Baja la música mientras alguien habla por el chat de voz. */
export function duckTracks(on: boolean) {
  ducked = on;
  const core = audioCore();
  if (!core || !gain || !playing) return;
  const t = core.ctx.currentTime;
  gain.gain.cancelScheduledValues(t);
  gain.gain.setValueAtTime(gain.gain.value, t);
  gain.gain.linearRampToValueAtTime(level(), t + (on ? 0.25 : 1.2));
}
