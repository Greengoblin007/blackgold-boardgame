// Efectos de sonido sintetizados con Web Audio (sin archivos). La música está en music.ts.
// El navegador solo deja sonar audio tras un gesto del usuario: el contexto se crea
// en la primera interacción.

import { diceMs } from './timing';

const MUTE_KEY = 'solares.muted';

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let sfxBus: GainNode | null = null;
let musicBus: GainNode | null = null;
let noiseBuf: AudioBuffer | null = null;
let muted = (() => { try { return localStorage.getItem(MUTE_KEY) === '1'; } catch { return false; } })();
const listeners = new Set<(m: boolean) => void>();
const unlockListeners = new Set<() => void>();

/** Contexto de audio compartido: efectos y música van por buses separados. */
export function audioCore() {
  if (!ctx) {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = 0.5;
    master.connect(ctx.destination);
    sfxBus = ctx.createGain();
    sfxBus.connect(master);
    musicBus = ctx.createGain();
    musicBus.connect(master);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  if (ctx.state === 'suspended') void ctx.resume();
  return { ctx, musicBus: musicBus!, noiseBuf: noiseBuf! };
}

function audio(): AudioContext | null {
  if (muted) return null;
  return audioCore()?.ctx ?? null;
}

let unlocked = false;
const unlockedSubs = new Set<() => void>();

/** Se llama en cuanto el navegador deja sonar audio (al entrar, o tras el primer gesto). */
export function onAudioUnlocked(f: () => void) {
  if (unlocked) f(); else unlockListeners.add(f);
}

/** ¿Ya puede sonar audio? (y aviso cuando pase, para quitar el «toca para activar la música»). */
export const isAudioUnlocked = () => unlocked;
export function onAudioUnlockedChange(f: () => void) {
  unlockedSubs.add(f);
  return () => { unlockedSubs.delete(f); };
}

// El navegador no deja sonar nada hasta que el usuario toca la página. Se desbloquea con el
// primer gesto; y si el navegador ya lo permite al entrar (sitio visitado a menudo), al momento.
if (typeof window !== 'undefined') {
  const unlock = () => {
    if (unlocked) return;
    unlocked = true;
    unlockListeners.forEach((f) => f());
    unlockListeners.clear();
    unlockedSubs.forEach((f) => f());
  };
  // (En el móvil, tocar la pantalla —pointerdown con el dedo— aún no deja sonar audio: el
  // navegador lo permite al levantar el dedo (touchend / click). Si se desbloqueaba ahí, la
  // música grabada no arrancaba nunca.)
  const events = ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown'] as const;
  const gesture = (e: Event) => {
    if (e.type === 'pointerdown' && (e as PointerEvent).pointerType !== 'mouse') return;
    audioCore();
    unlock();
    events.forEach((t) => window.removeEventListener(t, gesture, true));
  };
  events.forEach((t) => window.addEventListener(t, gesture, true));
  // ¿Deja sonar ya? Se prueba creando el contexto sin esperar al gesto.
  try {
    const c = audioCore()?.ctx;
    if (c?.state === 'running') unlock();
    else c?.addEventListener('statechange', () => { if (c.state === 'running') unlock(); });
  } catch { /* sin Web Audio */ }
}

export const isMuted = () => muted;
export function setMuted(m: boolean) {
  muted = m;
  try { localStorage.setItem(MUTE_KEY, m ? '1' : '0'); } catch { /* sin almacenamiento */ }
  listeners.forEach((f) => f(m));
}
export function onMuteChange(f: (m: boolean) => void) {
  listeners.add(f);
  return () => { listeners.delete(f); };
}

// --- Piezas básicas -----------------------------------------------------------

interface ToneOpts { type?: OscillatorType; freq: number; to?: number; at?: number; dur: number; gain?: number; attack?: number }

function tone({ type = 'sine', freq, to, at = 0, dur, gain = 0.3, attack = 0.005 }: ToneOpts) {
  const c = audio();
  if (!c || !sfxBus) return;
  const t = c.currentTime + at;
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(sfxBus);
  o.start(t);
  o.stop(t + dur + 0.02);
}

interface NoiseOpts { at?: number; dur: number; gain?: number; freq?: number; q?: number; type?: BiquadFilterType; to?: number }

function noise({ at = 0, dur, gain = 0.3, freq = 3000, q = 1, type = 'bandpass', to }: NoiseOpts) {
  const c = audio();
  if (!c || !sfxBus || !noiseBuf) return;
  const t = c.currentTime + at;
  const src = c.createBufferSource();
  src.buffer = noiseBuf;
  const f = c.createBiquadFilter();
  f.type = type;
  f.frequency.setValueAtTime(freq, t);
  if (to) f.frequency.exponentialRampToValueAtTime(to, t + dur);
  f.Q.value = q;
  const g = c.createGain();
  g.gain.setValueAtTime(gain, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(f).connect(g).connect(sfxBus);
  src.start(t, Math.random() * 0.5);
  src.stop(t + dur + 0.02);
}

/** Ruido que se acerca y pasa de largo: sube de volumen y de tono y se corta de golpe. */
function whoosh(at: number, dur: number, gain = 0.6) {
  const c = audio();
  if (!c || !sfxBus || !noiseBuf) return;
  const t = c.currentTime + at;
  const src = c.createBufferSource();
  src.buffer = noiseBuf;
  const f = c.createBiquadFilter();
  f.type = 'bandpass';
  f.Q.value = 1.2;
  f.frequency.setValueAtTime(350, t);
  f.frequency.exponentialRampToValueAtTime(2800, t + dur);
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + dur * 0.92);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.06);
  src.connect(f).connect(g).connect(sfxBus);
  src.start(t, Math.random() * 0.5);
  src.stop(t + dur + 0.1);
}

// --- Efectos --------------------------------------------------------------------

export const sfx = {
  /** «¡Es tu turno!»: un «whoosh» y el golpe seco de las letras contra la pantalla. */
  yourTurn() {
    const hit = 0.26; // = lo que tardan las letras en estamparse (TurnStamp)
    whoosh(0, hit);
    tone({ at: hit, freq: 150, to: 42, dur: 0.32, gain: 0.55 });
    tone({ at: hit, type: 'square', freq: 95, to: 50, dur: 0.12, gain: 0.12 });
    noise({ at: hit, dur: 0.16, gain: 0.55, freq: 700, q: 0.7, type: 'lowpass' });
    noise({ at: hit, dur: 0.05, gain: 0.3, freq: 3500, q: 1.5 });
  },
  /**
   * Dado rodando por la mesa (~1 s) y golpe final. Si el dado mueve el coche, el golpe no va
   * aquí sino con el primer salto (`diceLand`): programado aparte, en el móvil se separaba del
   * salto y se oía un «toc» de más (7 para 6 casillas).
   */
  dice(knock = true) {
    // Los golpecitos se reparten a lo largo de lo que rueda el dado; el golpe final, al caer.
    const k = diceMs() / 1000;
    let t = 0;
    for (let i = 0; i < 9; i++) {
      t += (0.05 + i * 0.012 + Math.random() * 0.04) * k;
      noise({ at: t, dur: 0.03, gain: 0.5 - i * 0.04, freq: 2500 + Math.random() * 1500, q: 4 });
      tone({ at: t, freq: 900 + Math.random() * 500, dur: 0.03, gain: 0.05, type: 'triangle' });
    }
    if (knock) sfx.diceLand(k);
  },
  /** El golpe del dado al caer. */
  diceLand(at = 0) {
    tone({ at, freq: 160, to: 90, dur: 0.12, gain: 0.35 });
    noise({ at, dur: 0.05, gain: 0.4, freq: 1500, q: 2 });
  },
  /** El coche avanza una casilla: un «toc» (con un golpe seco, para oírse por encima de la música). */
  hop(i = 0) {
    tone({ type: 'triangle', freq: i % 2 ? 640 : 560, to: i % 2 ? 820 : 720, dur: 0.09, gain: 0.24 });
    noise({ dur: 0.025, gain: 0.14, freq: 2600, q: 3 });
  },
  /** Llegada a la casilla final: dos notas ascendentes con un brillo. */
  land() {
    tone({ type: 'triangle', freq: 784, dur: 0.16, gain: 0.2 });
    tone({ type: 'triangle', at: 0.11, freq: 1175, dur: 0.38, gain: 0.2 });
    tone({ at: 0.11, freq: 2350, dur: 0.3, gain: 0.05 });
    tone({ at: 0.2, freq: 3136, dur: 0.25, gain: 0.03 });
  },
  /** Mensaje de chat de otro jugador. */
  chat() {
    // Dos notas («blip-blip»): un solo golpecito se perdía entre los demás sonidos.
    tone({ type: 'triangle', freq: 880, to: 1320, dur: 0.09, gain: 0.16 });
    tone({ type: 'triangle', at: 0.1, freq: 1175, to: 1760, dur: 0.11, gain: 0.14 });
  },
  /** Monedas al pasar por el Banco. */
  coins() {
    for (let i = 0; i < 6; i++) {
      tone({ at: i * 0.06, freq: 2600 + Math.random() * 900, dur: 0.18, gain: 0.12 });
      tone({ at: i * 0.06 + 0.01, freq: 4200 + Math.random() * 600, dur: 0.1, gain: 0.05 });
    }
  },
  /** Caja registradora: pagos de estancias y compras. */
  cash() {
    noise({ dur: 0.06, gain: 0.35, freq: 4000, q: 3 });
    tone({ at: 0.05, freq: 1320, dur: 0.5, gain: 0.18 });
    tone({ at: 0.05, freq: 1760, dur: 0.6, gain: 0.14 });
    tone({ at: 0.12, freq: 2640, dur: 0.4, gain: 0.06 });
  },
  /** Un billete que se coge o se suelta: el chasquido seco del papel. `low`: al quedártelo. */
  note(low = false) {
    const k = low ? 0.8 : 1;
    noise({ dur: 0.045, gain: 0.32, freq: 5200 * k, to: 2400 * k, q: 1.4 });
    noise({ at: 0.012, dur: 0.07, gain: 0.14, freq: 1600 * k, q: 0.9 });
    tone({ at: 0.004, freq: 210 * k, to: 120, dur: 0.05, gain: 0.05 });
  },
  /** Varios billetes a la vez (un fajo que se entrega o se recoge): roce y chasquidos seguidos. */
  notes(n = 4, at = 0) {
    noise({ at, dur: 0.12 + n * 0.04, gain: 0.08, freq: 3200, to: 1800, q: 0.7 });
    for (let i = 0; i < n; i++) {
      const t = at + i * (0.045 + Math.random() * 0.025);
      noise({ at: t, dur: 0.035, gain: 0.22 - i * 0.015, freq: 4200 + Math.random() * 1800, to: 2200, q: 1.6 });
    }
  },
  /** Alguien entra en la sala de espera: el «din-don» de la puerta. */
  join() {
    tone({ type: 'triangle', freq: 1319, dur: 0.5, gain: 0.2 });
    tone({ freq: 2638, dur: 0.3, gain: 0.04 });
    tone({ type: 'triangle', at: 0.22, freq: 1047, dur: 0.8, gain: 0.2 });
    tone({ at: 0.22, freq: 2094, dur: 0.45, gain: 0.04 });
  },
  /** Timbre: un «¡din!» metálico de campanilla. */
  bell() {
    // Golpecito del pulsador y la campana: parciales inarmónicos que se apagan despacio.
    noise({ dur: 0.02, gain: 0.25, freq: 6000, q: 2 });
    const f = 2350;
    [[1, 0.2, 1.6], [2.32, 0.08, 1.1], [3.95, 0.045, 0.7], [5.6, 0.02, 0.45]].forEach(([k, gain, dur]) =>
      tone({ freq: f * k, dur, gain, attack: 0.002 }));
    // Un leve vaivén (batido) como el de una campana de verdad.
    tone({ freq: f * 1.004, dur: 1.4, gain: 0.08, attack: 0.002 });
  },
  /** Un pozo nuevo (Oro Negro): golpes de la perforadora, el rugido que sube del subsuelo y el
   *  borbotón del crudo al brotar, con sus burbujas. */
  build() {
    for (let i = 0; i < 3; i++) {
      tone({ at: i * 0.12, freq: 120, to: 60, dur: 0.1, gain: 0.32 });
      noise({ at: i * 0.12, dur: 0.05, gain: 0.22, freq: 1400, q: 1.5 });
    }
    noise({ at: 0.32, dur: 0.45, gain: 0.3, freq: 180, to: 900, type: 'lowpass', q: 0.9 });
    noise({ at: 0.62, dur: 0.5, gain: 0.22, freq: 900, to: 300, q: 0.8 });
    for (let i = 0; i < 7; i++) {
      const f = 260 + Math.random() * 260;
      tone({ at: 0.64 + i * 0.06 + Math.random() * 0.03, freq: f, to: f * 1.9, dur: 0.07, gain: 0.12 });
    }
  },
  /** La sirena grave de un petrolero (al caer en una ruta): dos notas en quinta, que entran
   *  despacio y se apagan. */
  horn() {
    for (const [f, g] of [[98, 0.16], [147, 0.1]] as const) {
      tone({ type: 'sawtooth', freq: f, dur: 1.15, gain: g * 0.45, attack: 0.12 });
      tone({ freq: f, dur: 1.2, gain: g, attack: 0.1 });
    }
  },
  /** Un edificio brota del suelo: zumbido que sube, golpe sordo y cascotes. */
  rise() {
    noise({ dur: 0.32, gain: 0.18, freq: 350, to: 2200, q: 1.2 });
    tone({ at: 0.28, freq: 120, to: 50, dur: 0.28, gain: 0.38 });
    noise({ at: 0.28, dur: 0.55, gain: 0.28, freq: 800, to: 180, type: 'lowpass', q: 0.8 });
    for (let i = 0; i < 6; i++) {
      noise({ at: 0.34 + i * 0.055 + Math.random() * 0.04, dur: 0.035, gain: 0.1, freq: 2400 + Math.random() * 2400, q: 4 });
    }
  },
  /** Permiso denegado. */
  denied() {
    tone({ type: 'square', freq: 120, dur: 0.18, gain: 0.12 });
    tone({ type: 'square', at: 0.22, freq: 100, dur: 0.3, gain: 0.12 });
  },
  /** ¡H! Gratis. */
  free() {
    [523, 659, 784, 1047].forEach((f, i) => tone({ type: 'triangle', at: i * 0.08, freq: f, dur: 0.25, gain: 0.18 }));
  },
  /** Entrada colocada. */
  entrance() {
    tone({ freq: 880, dur: 0.25, gain: 0.18 });
    tone({ at: 0.12, freq: 1320, dur: 0.45, gain: 0.16 });
  },
  /** Mazo de subasta. */
  gavel() {
    for (const at of [0, 0.16]) {
      tone({ at, freq: 420, to: 260, dur: 0.08, gain: 0.35 });
      noise({ at, dur: 0.04, gain: 0.3, freq: 2200, q: 3 });
    }
  },
  /** Puja. */
  bid() {
    tone({ type: 'triangle', freq: 1000, dur: 0.08, gain: 0.12 });
  },
  /** Edificio derribado (se vende). */
  demolish() {
    noise({ dur: 0.9, gain: 0.5, freq: 900, to: 120, type: 'lowpass', q: 0.7 });
    tone({ freq: 70, to: 40, dur: 0.8, gain: 0.3 });
  },
  /** No llega el dinero. */
  debt() {
    tone({ type: 'triangle', freq: 440, dur: 0.2, gain: 0.15 });
    tone({ type: 'triangle', at: 0.18, freq: 330, dur: 0.35, gain: 0.15 });
  },
  /** Bancarrota: trombón triste. */
  /** Rótulo de algo bueno («¡GRATIS!», «¡A COBRAR!»…): «whoosh» corto y un acorde brillante al llegar. */
  stampGood() {
    const hit = 0.2;
    whoosh(0, hit, 0.4);
    [784, 988, 1175].forEach((f, i) => tone({ type: 'triangle', at: hit + i * 0.06, freq: f, dur: 0.35, gain: 0.16 }));
    tone({ at: hit + 0.18, freq: 2350, dur: 0.3, gain: 0.05 });
  },
  /** Rótulo de algo malo («¡OH NO!», «¡DENEGADO!»…): «whoosh», golpe seco y dos notas que bajan. */
  stampBad() {
    const hit = 0.23;
    whoosh(0, hit, 0.5);
    tone({ at: hit, freq: 130, to: 45, dur: 0.3, gain: 0.5 });
    noise({ at: hit, dur: 0.12, gain: 0.45, freq: 650, q: 0.7, type: 'lowpass' });
    tone({ type: 'sawtooth', at: hit + 0.08, freq: 311, dur: 0.22, gain: 0.06 });
    tone({ type: 'sawtooth', at: hit + 0.3, freq: 233, to: 220, dur: 0.45, gain: 0.06 });
  },
  /** «¡Arruinado!»: el mismo «whoosh», pero el golpe es más grave y retumba (va sobre el de la quiebra). */
  ruined() {
    const hit = 0.3; // = lo que tardan las letras en estamparse (RuinStamp)
    whoosh(0, hit, 0.5);
    tone({ at: hit, freq: 110, to: 32, dur: 0.6, gain: 0.6 });
    tone({ at: hit, type: 'square', freq: 70, to: 38, dur: 0.2, gain: 0.12 });
    noise({ at: hit, dur: 0.35, gain: 0.5, freq: 450, q: 0.6, type: 'lowpass' });
  },
  bankrupt() {
    [392, 370, 349].forEach((f, i) => tone({ type: 'sawtooth', at: i * 0.32, freq: f, dur: 0.3, gain: 0.08 }));
    tone({ type: 'sawtooth', at: 0.96, freq: 330, to: 300, dur: 0.9, gain: 0.08 });
  },
  /** Fanfarria de victoria. */
  win() {
    [523, 659, 784].forEach((f, i) => tone({ type: 'triangle', at: i * 0.12, freq: f, dur: 0.2, gain: 0.2 }));
    [523, 659, 784, 1047].forEach((f) => tone({ type: 'triangle', at: 0.4, freq: f, dur: 1.2, gain: 0.14 }));
  },
};

// En desarrollo, al recargar este módulo en caliente, se cierra el contexto viejo:
// si no, quedarían dos motores de audio sonando a la vez.
if (import.meta.hot) {
  import.meta.hot.dispose(() => { void ctx?.close(); ctx = null; });
}
