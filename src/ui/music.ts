// Música de fondo generada en directo, con varios temas que se van sucediendo:
//  · Lounge: jazz suave de salón (piano eléctrico FM, contrabajo andando, escobillas, vibráfono).
//  · Bossa nova: guitarra de nailon, bajo sincopado, clave, shaker y flauta.
//  · Calipso: steel drum, bajo saltarín, congas y shaker.
//  · Balada: pad, arpegios de piano eléctrico, bombo y aro suaves.
//  · Vals: «um-pa-pa» en 3/4, cuerdas y caja de música.
//  · Reggae: guitarra y órgano a contratiempo, bajo profundo, «one drop» y melódica.
//  · Funk: clavinet, bajo de octavas, caja y charles abierto, cuerdas.
//  · Samba: surdo, tamborim, pandeiro, cavaquinho y trompeta con sordina.
//  · Arcade: chiptune de 8 bits con arpegios y batería de ruido.
// Y temas de inspiración viajera (vienen de Hotel): Waikiki (ukelele y slide), Taj Mahal (sitar, tanpura,
// tabla), Safari (marimbas, kalimba, djembé), Fujiyama (koto, shakuhachi, taiko), Royal
// (minueto con clavecín), President (ragtime), L'Etoile (vals musette con acordeón) y
// Boomerang (didgeridoo y palos de ritmo).
// Cada tema suena unos dos minutos, acaba en su acorde de tónica y, tras una pausa, entra
// otro (al azar, sin repetir el que acaba). Dentro de cada tema las secciones se encadenan al
// azar y bajo, acompañamiento, percusión y melodía se eligen al vuelo: nunca suena igual.
// Se programa con antelación sobre el reloj de Web Audio, así no se desfasa.

import { audioCore, onAudioUnlocked } from './sound';
import { duckTracks, startTracks, stopTracks } from './musicTracks';

const MUSIC_KEY = 'solares.music';
const VOLUME = 0.28;
const THEME_SECONDS = 120; // tras esto, el tema acaba al terminar la sección en curso
const GAP_SECONDS = 4.5; // del acorde final al siguiente tema

type Quality = 'maj' | 'min' | 'dom';
interface Chord { root: number; q: Quality; voicing: number[] }

const INTERVALS: Record<Quality, number[]> = { maj: [0, 4, 7, 11], min: [0, 3, 7, 10], dom: [0, 4, 7, 10] };
const SCALE = [0, 2, 4, 5, 7, 9, 11]; // mayor (todo se escribe en Do y se transporta)
const PENTA = [0, 2, 4, 7, 9]; // pentatónica
const KAFI = [0, 2, 3, 5, 7, 9, 10]; // raga Kafi (dórico)
const A_MINOR = [9, 11, 0, 2, 4, 5, 8]; // La menor armónica

// Acordes con voicings sin fundamental (registro medio), como haría un pianista de bar.
const C: Record<string, Chord> = {
  Cmaj9: { root: 36, q: 'maj', voicing: [52, 55, 59, 62] },
  C69: { root: 36, q: 'maj', voicing: [52, 57, 62, 67] },
  Am9: { root: 33, q: 'min', voicing: [55, 59, 60, 64] },
  Dm9: { root: 38, q: 'min', voicing: [53, 57, 60, 64] },
  G13: { root: 31, q: 'dom', voicing: [53, 59, 64, 69] },
  Em9: { root: 40, q: 'min', voicing: [55, 59, 62, 66] },
  A7b9: { root: 33, q: 'dom', voicing: [55, 61, 64, 70] },
  Fmaj9: { root: 41, q: 'maj', voicing: [57, 60, 64, 67] },
  Bb13: { root: 34, q: 'dom', voicing: [56, 62, 67, 72] },
  A7: { root: 33, q: 'dom', voicing: [55, 61, 64, 69] },
  Ebmaj9: { root: 39, q: 'maj', voicing: [55, 58, 62, 65] },
  // Tríadas y cuatriadas sencillas para el calipso.
  C: { root: 36, q: 'maj', voicing: [55, 60, 64, 67] },
  F: { root: 41, q: 'maj', voicing: [57, 60, 65, 69] },
  G7: { root: 43, q: 'dom', voicing: [55, 59, 62, 65] },
  Am7: { root: 45, q: 'min', voicing: [57, 60, 64, 67] },
  Dm7: { root: 38, q: 'min', voicing: [57, 60, 62, 65] },
  Em7: { root: 40, q: 'min', voicing: [55, 59, 62, 64] },
  E7: { root: 40, q: 'dom', voicing: [56, 59, 62, 64] },
  A7s: { root: 45, q: 'dom', voicing: [55, 61, 64, 67] },
  D7: { root: 38, q: 'dom', voicing: [54, 57, 60, 62] },
  // Bordones (sin tercera clara): fundamental, quinta y octava.
  Drone: { root: 36, q: 'min', voicing: [48, 55, 60, 67] },
  BbDrone: { root: 34, q: 'maj', voicing: [46, 53, 58, 65] },
  Am: { root: 45, q: 'min', voicing: [57, 60, 64, 69] },
  E7m: { root: 40, q: 'dom', voicing: [56, 59, 62, 64] },
};

interface Ctx { inBar: number; bar: number; t: number; chord: Chord; next: Chord; beat: number }
interface Theme {
  name: string;
  bpm: number;
  /** Parte del pulso que dura la primera corchea de cada par (0,5 = recto; 2/3 = swing). */
  swing: number;
  /** Transporte en semitonos sobre Do. */
  key: number;
  /** Secciones de 8 compases que se encadenan al azar. */
  sections: string[][];
  /** Corcheas por compás (8 = 4/4; 6 = vals en 3/4). */
  eighths?: number;
  /** Ajuste de volumen, para que todos los temas suenen parecido de fuerte. */
  gain?: number;
  play(ctx: AudioContext, c: Ctx): void;
  /** El acorde final, que se deja sonar antes de pasar al siguiente tema. */
  end(ctx: AudioContext, t: number, chord: Chord, beat: number): void;
}

const pick = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)];
const chance = (p: number) => Math.random() < p;

let key = 0;
const hz = (m: number) => 440 * 2 ** ((m + key - 69) / 12);

// --- Melodía: pasos cortos por la escala, cayendo sobre notas del acorde en los pulsos fuertes.
let lead = 76;
function melodyNote(chord: Chord, strong: boolean, lo: number, hi: number, scale = SCALE) {
  // En los pulsos fuertes, notas del acorde que estén en la escala (si no hay, la escala).
  const chordTones = INTERVALS[chord.q].map((i) => (chord.root + i) % 12).filter((n) => scale.includes(n));
  const tones = chordTones.length ? chordTones : scale;
  const ok = (m: number) => (strong ? tones : scale).includes(((m % 12) + 12) % 12);
  const cands: number[] = [];
  for (let d = -4; d <= 4; d++) if (d !== 0 && ok(lead + d) && lead + d >= lo && lead + d <= hi) cands.push(lead + d);
  // Preferir los pasos cortos.
  const near = cands.filter((m) => Math.abs(m - lead) <= 2);
  lead = near.length && chance(0.7) ? pick(near) : cands.length ? pick(cands) : Math.round((lo + hi) / 2);
  return lead;
}

const THEMES: Theme[] = [
  {
    name: 'lounge', bpm: 74, swing: 2 / 3, key: 0,
    sections: [
      ['Cmaj9', 'Am9', 'Dm9', 'G13', 'Em9', 'A7b9', 'Dm9', 'G13'],
      ['Fmaj9', 'Bb13', 'Em9', 'A7', 'Dm9', 'G13', 'C69', 'C69'],
      ['Cmaj9', 'Ebmaj9', 'Dm9', 'G13', 'Cmaj9', 'Am9', 'Dm9', 'G13'],
    ],
    play(ctx, { inBar, t, chord, next, beat }) {
      // Contrabajo: negras andando y nota de paso hacia el siguiente acorde.
      if (inBar % 2 === 0) {
        const b = inBar / 2;
        const iv = INTERVALS[chord.q];
        let note = chord.root;
        if (b === 1) note = chord.root + pick([iv[1], iv[2]]);
        if (b === 2) note = chord.root + pick([iv[2], iv[3], 12]);
        if (b === 3) note = next.root + pick([-1, 1, 2]);
        bass(ctx, note, t, beat * 0.95);
      }
      // Piano: acorde en el 1 (a veces anticipado) y a veces en el «y» del 3.
      if (inBar === 0 && chance(0.85)) piano(ctx, chord.voicing, t, beat * 2.6, 0.06);
      if (inBar === 5 && chance(0.4)) piano(ctx, chord.voicing, t, beat * 1.5, 0.04);
      if (inBar === 7 && chance(0.2)) piano(ctx, next.voicing, t, beat * 1.8, 0.05);
      // Escobillas: barrido en 2 y 4, y un roce suave en las corcheas.
      if (inBar === 2 || inBar === 6) brush(ctx, t, 0.22, 0.05);
      else if (chance(0.6)) brush(ctx, t, 0.06, 0.018);
      // Vibráfono ocasional sobre notas del acorde.
      if (inBar % 2 === 0 && chance(0.09)) {
        const tones = INTERVALS[chord.q].map((i) => chord.root + 36 + i);
        vibes(ctx, pick(tones) + pick([0, 12]), t);
      }
    },
    end(ctx, t, chord, beat) {
      piano(ctx, chord.voicing, t, beat * 6, 0.06);
      bass(ctx, chord.root, t, beat * 3);
      vibes(ctx, chord.root + 48 + 4, t + beat);
    },
  },
  {
    name: 'bossa', bpm: 132, swing: 0.5, key: 2,
    sections: [
      ['Cmaj9', 'Cmaj9', 'Dm9', 'G13', 'Em9', 'A7b9', 'Dm9', 'G13'],
      ['Fmaj9', 'Fmaj9', 'Em9', 'A7b9', 'Dm9', 'G13', 'C69', 'C69'],
      ['Am9', 'Am9', 'Dm9', 'G13', 'Cmaj9', 'Fmaj9', 'Dm9', 'G13'],
    ],
    play(ctx, { inBar, bar, t, chord, next, beat }) {
      const e = beat / 2;
      const fifth = chord.root + 7;
      // Bajo de bossa: fundamental en el 1, quinta en el «y» del 2 y en el 3, paso al siguiente.
      if (inBar === 0) bass(ctx, chord.root, t, e * 2.8, 0.2);
      if (inBar === 3) bass(ctx, fifth - 12, t, e * 0.9, 0.16);
      if (inBar === 4) bass(ctx, fifth - 12, t, e * 2.6, 0.18);
      if (inBar === 7 && chance(0.6)) bass(ctx, next.root + pick([-1, 2]), t, e * 0.9, 0.14);
      // Guitarra: acordes sincopados que cambian de un compás al siguiente.
      const comp = bar % 2 === 0 ? [0, 3, 5] : [2, 4, 7];
      if (comp.includes(inBar)) guitar(ctx, inBar === 7 ? next.voicing : chord.voicing, t, e * 1.6, inBar === 0 ? 0.05 : 0.04);
      // Clave (aro) en dos compases y shaker en todas las corcheas.
      const clave = bar % 2 === 0 ? [0, 3, 6] : [2, 4];
      if (clave.includes(inBar)) rim(ctx, t, 0.05);
      shaker(ctx, t, inBar % 2 ? 0.03 : 0.018);
      // Flauta: frases que respiran (calla al final de cada dos compases y a veces un compás entero).
      const rest = (bar % 2 === 1 && inBar >= 5) || bar % 8 === 7;
      if (!rest && (bar >> 1) % 2 === 0 && chance(inBar % 2 ? 0.35 : 0.55)) {
        flute(ctx, melodyNote(chord, inBar % 4 === 0, 72, 86), t, e * pick([1, 1, 2, 3]));
      }
    },
    end(ctx, t, chord, beat) {
      guitar(ctx, chord.voicing, t, beat * 6, 0.05);
      bass(ctx, chord.root, t, beat * 3, 0.2);
      flute(ctx, chord.root + 48, t + beat / 2, beat * 3);
    },
  },
  {
    name: 'calypso', bpm: 112, swing: 0.54, key: 5,
    sections: [
      ['C', 'F', 'G7', 'C', 'C', 'F', 'G7', 'C'],
      ['F', 'F', 'C', 'C', 'Dm7', 'G7', 'C', 'C'],
      ['Am7', 'Dm7', 'G7', 'C', 'F', 'G7', 'C', 'G7'],
    ],
    play(ctx, { inBar, bar, t, chord, next, beat }) {
      const e = beat / 2;
      // Bajo saltarín: fundamental, quinta y octava.
      if (inBar === 0) bass(ctx, chord.root, t, e * 1.6, 0.22);
      if (inBar === 3) bass(ctx, chord.root + 7, t, e * 0.9, 0.17);
      if (inBar === 4) bass(ctx, chord.root + 12, t, e * 1.6, 0.18);
      if (inBar === 6) bass(ctx, chance(0.5) ? chord.root + 7 : next.root - 1, t, e * 1.4, 0.17);
      // Acordes a contratiempo, cortos.
      if (inBar % 2 === 1) guitar(ctx, chord.voicing.slice(1), t, e * 0.8, 0.028);
      // Percusión: bombo suave en 1 y 3, congas y shaker.
      if (inBar === 0 || inBar === 4) kick(ctx, t, 0.16);
      if (inBar === 3 || inBar === 6) conga(ctx, t, 190, 0.09);
      if (inBar === 7 || (inBar === 2 && chance(0.5))) conga(ctx, t, 290, 0.07);
      shaker(ctx, t, inBar % 2 ? 0.028 : 0.016);
      // Steel drum: melodía alegre; las notas largas se redoblan, como en un pan de verdad.
      const rest = bar % 4 === 3 && inBar >= 4;
      if (!rest && chance(inBar % 2 ? 0.4 : 0.7)) {
        const m = melodyNote(chord, inBar % 2 === 0, 67, 84);
        pan(ctx, m, t, 0.05);
        if (inBar % 4 === 0 && chance(0.3)) pan(ctx, m, t + e * 0.5, 0.035);
      }
    },
    end(ctx, t, chord, beat) {
      pan(ctx, chord.root + 36, t, 0.05);
      pan(ctx, chord.root + 40, t + 0.06, 0.045);
      pan(ctx, chord.root + 43, t + 0.12, 0.045);
      pan(ctx, chord.root + 48, t + 0.18, 0.05);
      bass(ctx, chord.root, t, beat * 2, 0.22);
      kick(ctx, t, 0.16);
    },
  },
  {
    name: 'ballad', bpm: 68, swing: 0.58, key: -3,
    sections: [
      ['Fmaj9', 'Em9', 'Dm9', 'Cmaj9', 'Fmaj9', 'Em9', 'Dm9', 'G13'],
      ['Am9', 'Em9', 'Fmaj9', 'Cmaj9', 'Dm9', 'Am9', 'Bb13', 'G13'],
      ['Cmaj9', 'Am9', 'Fmaj9', 'G13', 'Ebmaj9', 'Dm9', 'Bb13', 'G13'],
    ],
    play(ctx, { inBar, bar, t, chord, beat }) {
      const e = beat / 2;
      // Pad que sostiene todo el compás.
      if (inBar === 0) pad(ctx, chord.voicing, t, beat * 4);
      // Bajo: notas largas.
      if (inBar === 0) bass(ctx, chord.root, t, beat * 1.9, 0.2);
      if (inBar === 4) bass(ctx, chord.root + pick([0, 7, 12]), t, beat * 1.8, 0.16);
      // Piano eléctrico arpegiado, subiendo y bajando por el acorde.
      const v = chord.voicing.map((m) => m + 12);
      const order = bar % 2 === 0 ? [0, 1, 2, 3, 2, 1, 2, 3] : [3, 2, 1, 2, 0, 1, 3, 2];
      if (chance(0.8)) piano(ctx, [v[order[inBar]]], t, e * 3, inBar === 0 ? 0.045 : 0.032);
      // Batería suave: bombo, aro en 2 y 4, y un charles muy fino.
      if (inBar === 0 || (inBar === 5 && chance(0.6))) kick(ctx, t, 0.15);
      if (inBar === 2 || inBar === 6) rim(ctx, t, 0.04);
      shaker(ctx, t, 0.012);
    },
    end(ctx, t, chord, beat) {
      pad(ctx, chord.voicing, t, beat * 6);
      bass(ctx, chord.root, t, beat * 3, 0.2);
      piano(ctx, chord.voicing.map((m) => m + 12), t, beat * 5, 0.04);
    },
  },

  {
    // Vals de salón de baile en 3/4: «um-pa-pa», cuerdas y caja de música.
    name: 'vals', bpm: 150, swing: 0.5, key: 7, eighths: 6,
    sections: [
      ['C', 'C', 'G7', 'G7', 'G7', 'G7', 'C', 'C'],
      ['F', 'F', 'C', 'C', 'D7', 'D7', 'G7', 'G7'],
      ['Am7', 'Am7', 'Dm7', 'Dm7', 'G7', 'G7', 'C', 'C'],
      ['C', 'E7', 'Am7', 'A7s', 'Dm7', 'G7', 'C', 'G7'],
    ],
    play(ctx, { inBar, bar, t, chord, beat }) {
      // Bajo en el 1; acorde corto en el 2 y el 3.
      if (inBar === 0) bass(ctx, bar % 2 === 0 ? chord.root : chord.root + 7, t, beat * 0.9, 0.2);
      if (inBar === 2 || inBar === 4) guitar(ctx, chord.voicing, t, beat * 0.5, 0.024);
      // Cuerdas que sostienen dos compases.
      if (inBar === 0 && bar % 2 === 0) strings(ctx, chord.voicing.map((m) => m + 12), t, beat * 6);
      // Caja de música: melodía en negras y alguna corchea de adorno.
      const rest = bar % 4 === 3 && inBar >= 2;
      if (!rest && (inBar % 2 === 0 ? chance(0.75) : chance(0.18))) {
        musicBox(ctx, melodyNote(chord, inBar === 0, 72, 88), t, 0.05);
      }
    },
    end(ctx, t, chord, beat) {
      bass(ctx, chord.root, t, beat * 3, 0.2);
      strings(ctx, chord.voicing.map((m) => m + 12), t, beat * 5);
      musicBox(ctx, chord.root + 48, t, 0.05);
      musicBox(ctx, chord.root + 52, t + beat, 0.04);
      musicBox(ctx, chord.root + 55, t + beat * 2, 0.045);
    },
  },
  {
    // Reggae: guitarra y órgano a contratiempo, bajo profundo y batería «one drop».
    name: 'reggae', bpm: 76, swing: 0.56, key: -1,
    sections: [
      ['C', 'C', 'F', 'F', 'C', 'C', 'G7', 'G7'],
      ['Am7', 'Am7', 'F', 'F', 'C', 'C', 'G7', 'G7'],
      ['F', 'G7', 'Em7', 'Am7', 'Dm7', 'G7', 'C', 'C'],
    ],
    play(ctx, { inBar, bar, t, chord, beat }) {
      const e = beat / 2;
      // Skank: acorde seco en el 2 y el 4; «burbuja» de órgano en los contratiempos.
      if (inBar === 2 || inBar === 6) guitar(ctx, chord.voicing.map((m) => m + 12), t, e * 0.6, 0.04);
      if (inBar % 2 === 1 && chance(0.7)) organ(ctx, chord.voicing.slice(1), t, e * 0.7, 0.012);
      // Bajo: una frase por compás, con silencios.
      const iv = INTERVALS[chord.q];
      const line: Record<number, number> = bar % 2 === 0 ? { 0: 0, 3: iv[2], 4: 12, 6: iv[2] } : { 0: 0, 2: iv[1], 5: iv[2], 7: -2 };
      if (line[inBar] !== undefined && (inBar === 0 || chance(0.85))) bass(ctx, (chord.root > 40 ? chord.root - 12 : chord.root) + line[inBar], t, e * 1.5, 0.24);
      // One drop: bombo y aro juntos en el 3; charles en las corcheas.
      if (inBar === 4) { kick(ctx, t, 0.18); rim(ctx, t, 0.06); }
      hat(ctx, t, inBar % 2 ? 0.016 : 0.01);
      // Melódica de vez en cuando.
      if (bar % 4 >= 2 && chance(inBar % 2 ? 0.2 : 0.4)) melodica(ctx, melodyNote(chord, inBar % 4 === 0, 67, 81), t, e * pick([1, 2, 2]));
    },
    end(ctx, t, chord, beat) {
      guitar(ctx, chord.voicing.map((m) => m + 12), t, beat * 3, 0.04);
      organ(ctx, chord.voicing, t, beat * 4, 0.012);
      bass(ctx, chord.root, t, beat * 3, 0.24);
      kick(ctx, t, 0.18);
    },
  },
  {
    // Funk-disco elegante: clavinet, bajo con octavas, charles abierto y caja.
    name: 'funk', bpm: 108, swing: 0.5, key: 2,
    sections: [
      ['Dm9', 'Dm9', 'G13', 'G13', 'Dm9', 'Dm9', 'G13', 'A7b9'],
      ['Em9', 'A7', 'Dm9', 'G13', 'Em9', 'A7', 'Dm9', 'G13'],
      ['Fmaj9', 'Em9', 'Dm9', 'Cmaj9', 'Bb13', 'A7b9', 'Dm9', 'Dm9'],
    ],
    play(ctx, { inBar, bar, t, chord, next, beat }) {
      const e = beat / 2;
      // Bajo de octavas, con paso al acorde siguiente.
      const oct = [0, 12, 0, 12, 0, 12, 0, 12];
      if (inBar < 7 || chance(0.3)) bass(ctx, chord.root + oct[inBar], t, e * 0.8, inBar % 2 ? 0.16 : 0.22);
      else bass(ctx, next.root - 1, t, e * 0.8, 0.18);
      // Clavinet sincopado.
      const comp = bar % 2 === 0 ? [1, 3, 4, 6] : [0, 3, 5, 7];
      if (comp.includes(inBar) && chance(0.85)) clav(ctx, chord.voicing.slice(1).map((m) => m + 12), t, e * 0.5, 0.03);
      // Batería: bombo en todos los pulsos, caja en 2 y 4, charles abierto a contratiempo.
      if (inBar % 2 === 0) kick(ctx, t, 0.15);
      if (inBar === 2 || inBar === 6) snare(ctx, t, 0.06);
      hat(ctx, t, inBar % 2 ? 0.028 : 0.012, inBar % 2 ? 0.16 : 0.04);
      // Cuerdas largas cada dos compases.
      if (inBar === 0 && bar % 2 === 0 && chance(0.7)) strings(ctx, chord.voicing.map((m) => m + 12), t, beat * 7);
    },
    end(ctx, t, chord, beat) {
      strings(ctx, chord.voicing.map((m) => m + 12), t, beat * 5);
      clav(ctx, chord.voicing.map((m) => m + 12), t, beat * 1.5, 0.03);
      bass(ctx, chord.root, t, beat * 2, 0.22);
      kick(ctx, t, 0.15);
    },
  },
  {
    // Samba suave: surdo, tamborim, pandeiro y cavaquinho, con trompeta con sordina.
    name: 'samba', bpm: 100, swing: 0.52, key: 3,
    sections: [
      ['Cmaj9', 'A7b9', 'Dm9', 'G13', 'Cmaj9', 'A7b9', 'Dm9', 'G13'],
      ['Fmaj9', 'Bb13', 'Em9', 'A7', 'Dm9', 'G13', 'C69', 'C69'],
      ['Em9', 'A7', 'Dm9', 'G13', 'Em9', 'A7b9', 'Dm9', 'G13'],
    ],
    play(ctx, { inBar, bar, t, chord, beat }) {
      const e = beat / 2;
      // Surdo: grave en el 2 y el 4, más corto en el 1 y el 3.
      if (inBar === 2 || inBar === 6) conga(ctx, t, 72, 0.2);
      if (inBar === 0 || inBar === 4) conga(ctx, t, 92, 0.08);
      // Bajo: fundamental y quinta.
      if (inBar === 0) bass(ctx, chord.root, t, e * 1.7, 0.2);
      if (inBar === 3) bass(ctx, chord.root + 7, t, e * 0.8, 0.14);
      if (inBar === 4) bass(ctx, chord.root + 7 - 12, t, e * 1.7, 0.18);
      // Tamborim y pandeiro.
      const tamb = bar % 2 === 0 ? [0, 2, 3, 5, 7] : [1, 3, 4, 6];
      if (tamb.includes(inBar)) rim(ctx, t, 0.035);
      shaker(ctx, t, inBar % 2 ? 0.026 : 0.014);
      shaker(ctx, t + e / 2, 0.01);
      // Cavaquinho: rasgueos cortos.
      if ([0, 3, 4, 6].includes(inBar) && chance(0.8)) guitar(ctx, chord.voicing.map((m) => m + 12), t, e * 0.7, 0.026);
      // Trompeta con sordina: frases de dos compases, una de cada dos.
      if ((bar >> 1) % 2 === 1 && !(bar % 2 === 1 && inBar >= 6) && chance(inBar % 2 ? 0.3 : 0.55)) {
        trumpet(ctx, melodyNote(chord, inBar % 4 === 0, 67, 81), t, e * pick([1, 1, 2, 3]));
      }
    },
    end(ctx, t, chord, beat) {
      guitar(ctx, chord.voicing.map((m) => m + 12), t, beat * 4, 0.03);
      bass(ctx, chord.root, t, beat * 2, 0.2);
      conga(ctx, t, 72, 0.2);
      trumpet(ctx, chord.root + 43, t + beat / 2, beat * 3);
    },
  },
  {
    // Arcade: chiptune de 8 bits, con arpegios rápidos, pulso cuadrado y batería de ruido.
    name: 'arcade', bpm: 120, swing: 0.5, key: 0,
    sections: [
      ['C', 'Am7', 'F', 'G7', 'C', 'Am7', 'F', 'G7'],
      ['F', 'G7', 'Em7', 'Am7', 'Dm7', 'G7', 'C', 'C'],
      ['Am7', 'F', 'C', 'G7', 'Am7', 'F', 'Dm7', 'G7'],
    ],
    play(ctx, { inBar, bar, t, chord, beat }) {
      const e = beat / 2;
      // Arpegio a semicorcheas sobre el acorde.
      const v = chord.voicing.map((m) => m + 12);
      chip(ctx, v[(inBar * 2) % 4], t, e * 0.45, 0.012, 'square');
      chip(ctx, v[(inBar * 2 + 1) % 4], t + e / 2, e * 0.45, 0.01, 'square');
      // Bajo de triángulo en corcheas.
      chip(ctx, chord.root + (inBar % 2 ? 12 : 0), t, e * 0.8, 0.07, 'triangle');
      // Batería de ruido.
      if (inBar === 0 || inBar === 4 || (inBar === 5 && chance(0.4))) kick(ctx, t, 0.14);
      if (inBar === 2 || inBar === 6) snare(ctx, t, 0.04);
      hat(ctx, t, 0.008, 0.03);
      // Melodía de pulso, una frase de cada dos.
      if ((bar >> 1) % 2 === 0 && !(bar % 2 === 1 && inBar >= 6) && chance(inBar % 2 ? 0.45 : 0.75)) {
        chip(ctx, melodyNote(chord, inBar % 2 === 0, 72, 86), t, e * pick([0.9, 0.9, 1.9]), 0.018, 'square');
      }
    },
    end(ctx, t, chord, beat) {
      [0, 4, 7, 12].forEach((iv, i) => chip(ctx, chord.root + 36 + iv, t + i * 0.08, beat * 2, 0.018, 'square'));
      chip(ctx, chord.root, t, beat * 2, 0.07, 'triangle');
    },
  },

  // --- Temas de los hoteles del tablero ------------------------------------------------
  {
    // Waikiki: ukelele, guitarra hawaiana con slide y bajo tranquilo.
    name: 'waikiki', bpm: 84, swing: 0.6, key: 5,
    sections: [
      ['C', 'C', 'F', 'C', 'D7', 'G7', 'C', 'G7'],
      ['F', 'F', 'C', 'A7s', 'D7', 'G7', 'C', 'C'],
      ['C', 'E7', 'F', 'C', 'D7', 'G7', 'C', 'G7'],
    ],
    play(ctx, { inBar, bar, t, chord, beat }) {
      const e = beat / 2;
      if (inBar === 0) bass(ctx, chord.root, t, beat * 1.6, 0.18);
      if (inBar === 4) bass(ctx, chord.root + 7 - 12, t, beat * 1.6, 0.15);
      // Ukelele: rasgueo abajo-arriba.
      if ([0, 2, 3, 4, 6, 7].includes(inBar)) guitar(ctx, chord.voicing.map((m) => m + 12), t, e * 1.2, inBar % 2 ? 0.018 : 0.028);
      shaker(ctx, t, inBar % 2 ? 0.014 : 0.008);
      // Guitarra hawaiana: frases largas con slide, una de cada dos.
      if ((bar >> 1) % 2 === 0 && !(bar % 2 === 1 && inBar >= 4) && inBar % 2 === 0 && chance(0.6)) {
        slide(ctx, melodyNote(chord, inBar % 4 === 0, 64, 81), t, e * pick([2, 2, 3, 4]));
      }
    },
    end(ctx, t, chord, beat) {
      guitar(ctx, chord.voicing.map((m) => m + 12), t, beat * 4, 0.03);
      slide(ctx, chord.root + 36, t, beat * 4);
      bass(ctx, chord.root, t, beat * 3, 0.18);
    },
  },
  {
    // Taj Mahal: bordón de tanpura, tabla y sitar sobre el raga Kafi.
    name: 'tajmahal', bpm: 92, swing: 0.5, key: 1,
    sections: [
      ['Drone', 'Drone', 'Drone', 'Drone', 'Drone', 'Drone', 'BbDrone', 'Drone'],
      ['Drone', 'Drone', 'BbDrone', 'BbDrone', 'Drone', 'Drone', 'Drone', 'Drone'],
    ],
    play(ctx, { inBar, bar, t, chord, beat }) {
      const e = beat / 2;
      // Tanpura: las cuatro cuerdas, una tras otra, cada compás.
      if (inBar % 2 === 0) pluckDrone(ctx, chord.voicing[inBar / 2], t, beat * 3);
      if (inBar === 0 && bar % 2 === 0) pad(ctx, [chord.root + 12, chord.root + 19], t, beat * 8);
      // Tabla: «dha» grave que sube, «na» y «tin» agudos.
      if (inBar === 0 || inBar === 3) tablaLow(ctx, t, 0.14);
      if ([2, 4, 6, 7].includes(inBar) || (inBar === 5 && chance(0.5))) conga(ctx, t, inBar === 7 ? 420 : 340, 0.06);
      if (chance(0.25)) conga(ctx, t + e / 2, 380, 0.03);
      // Sitar: frases que respiran.
      const rest = bar % 4 === 3 && inBar >= 4;
      if (!rest && bar % 8 >= 2 && chance(inBar % 2 ? 0.35 : 0.6)) sitar(ctx, melodyNote(chord, inBar % 4 === 0, 60, 79, KAFI), t, e * pick([1, 1, 2, 3]));
    },
    end(ctx, t, chord, beat) {
      chord.voicing.forEach((m, i) => pluckDrone(ctx, m, t + i * beat / 2, beat * 4));
      tablaLow(ctx, t, 0.14);
      sitar(ctx, chord.root + 36, t + beat, beat * 3);
    },
  },
  {
    // Safari: marimbas entrelazadas, kalimba, djembé y shaker (highlife).
    name: 'safari', bpm: 116, swing: 0.53, key: 0,
    sections: [
      ['C', 'F', 'G7', 'C', 'C', 'F', 'G7', 'C'],
      ['Am7', 'F', 'C', 'G7', 'Am7', 'F', 'C', 'G7'],
      ['F', 'C', 'G7', 'C', 'F', 'C', 'Dm7', 'G7'],
    ],
    play(ctx, { inBar, bar, t, chord, beat }) {
      const e = beat / 2;
      const v = chord.voicing;
      // Marimba: dos manos que se cruzan.
      marimba(ctx, v[[0, 2, 1, 3, 2, 0, 3, 1][inBar]], t, 0.05);
      if (inBar % 2 === 1 && chance(0.6)) marimba(ctx, v[(inBar + 1) % 4] + 12, t + e / 2, 0.03);
      if (inBar === 0 || inBar === 3 || inBar === 6) bass(ctx, inBar === 3 ? chord.root + 7 : chord.root, t, e * 1.4, 0.2);
      // Djembé y shaker.
      if (inBar === 0 || inBar === 5) conga(ctx, t, 110, 0.12);
      if ([2, 3, 6].includes(inBar)) conga(ctx, t, 260, 0.07);
      if (inBar === 7 && chance(0.5)) conga(ctx, t, 330, 0.06);
      shaker(ctx, t, inBar % 2 ? 0.024 : 0.012);
      // Kalimba: melodía pentatónica una frase de cada dos.
      if ((bar >> 1) % 2 === 1 && chance(inBar % 2 ? 0.35 : 0.6)) musicBox(ctx, melodyNote(chord, inBar % 2 === 0, 67, 84, PENTA), t, 0.04);
    },
    end(ctx, t, chord, beat) {
      chord.voicing.forEach((m, i) => marimba(ctx, m, t + i * 0.07, 0.05));
      bass(ctx, chord.root, t, beat * 2, 0.2);
      conga(ctx, t, 110, 0.12);
    },
  },
  {
    // Fujiyama: koto arpegiado, shakuhachi y algún taiko, en pentatónica.
    name: 'fujiyama', bpm: 70, swing: 0.5, key: 4,
    sections: [
      ['Am7', 'Am7', 'Em7', 'Em7', 'Dm7', 'Dm7', 'Am7', 'Am7'],
      ['C', 'C', 'Am7', 'Am7', 'Dm7', 'Em7', 'Am7', 'Am7'],
    ],
    play(ctx, { inBar, bar, t, chord, beat }) {
      const e = beat / 2;
      // Koto: arpegio pentatónico que sube y baja.
      // (las notas de la pentatónica desde la fundamental del acorde hacia arriba)
      const base = 57 + ((chord.root - 57) % 12 + 12) % 12;
      const scaleTones: number[] = [];
      for (let m = base; scaleTones.length < 5; m++) if (PENTA.includes(m % 12)) scaleTones.push(m);
      if (chance(0.75)) koto(ctx, scaleTones[[0, 1, 2, 3, 4, 3, 2, 1][inBar]], t, 0.05);
      if (inBar === 0) koto(ctx, chord.root + 12, t, 0.05);
      // Shakuhachi: notas largas, frases espaciadas.
      if (bar % 4 < 2 && inBar % 2 === 0 && chance(0.4)) shakuhachi(ctx, melodyNote(chord, inBar === 0, 69, 84, PENTA), t, e * pick([3, 4, 6]));
      // Taiko al empezar cada dos compases.
      if (inBar === 0 && bar % 2 === 0) kick(ctx, t, 0.16);
      if (inBar === 6 && bar % 4 === 3) kick(ctx, t, 0.1);
    },
    end(ctx, t, chord, beat) {
      [0, 2, 4, 7, 9, 12].forEach((i, k) => koto(ctx, chord.root + 21 + i, t + k * 0.09, 0.05));
      shakuhachi(ctx, chord.root + 45, t + beat, beat * 3);
      kick(ctx, t, 0.16);
    },
  },
  {
    // Royal: minueto barroco en 3/4 con clave (clavecín) y cuerdas.
    name: 'royal', bpm: 112, swing: 0.5, key: 7, gain: 1.6, eighths: 6,
    sections: [
      ['C', 'G7', 'C', 'F', 'C', 'G7', 'C', 'C'],
      ['Am7', 'E7', 'Am7', 'Dm7', 'G7', 'C', 'D7', 'G7'],
      ['F', 'C', 'Dm7', 'G7', 'Em7', 'Am7', 'G7', 'C'],
    ],
    play(ctx, { inBar, bar, t, chord, beat }) {
      const e = beat / 2;
      // Bajo en negras.
      if (inBar % 2 === 0) harpsichord(ctx, chord.root + [0, 7, 12][inBar / 2], t, beat * 0.9, 0.05);
      // Mano derecha: corcheas de la melodía, con notas del acorde en los pulsos.
      if (inBar % 2 === 0 || chance(0.7)) harpsichord(ctx, melodyNote(chord, inBar % 2 === 0, 67, 86), t, e * 0.95, 0.045);
      // Cuerdas suaves sosteniendo dos compases.
      if (inBar === 0 && bar % 4 === 0) strings(ctx, chord.voicing, t, beat * 6);
    },
    end(ctx, t, chord, beat) {
      [chord.root, ...chord.voicing.map((m) => m + 12)].forEach((m, i) => harpsichord(ctx, m, t + i * 0.05, beat * 3, 0.05));
      strings(ctx, chord.voicing, t, beat * 4);
    },
  },
  {
    // President: ragtime de piano, con bajo «stride» y melodía sincopada.
    name: 'president', bpm: 96, swing: 0.5, key: 0, gain: 1.15,
    sections: [
      ['C', 'C', 'A7s', 'A7s', 'D7', 'G7', 'C', 'G7'],
      ['F', 'F', 'C', 'A7s', 'D7', 'G7', 'C', 'C'],
      ['C', 'E7', 'F', 'D7', 'C', 'A7s', 'D7', 'G7'],
    ],
    play(ctx, { inBar, bar, t, chord, beat }) {
      const e = beat / 2;
      // Stride: bajo grave en 1 y 3, acorde en 2 y 4.
      if (inBar === 0) honky(ctx, [chord.root - 12, chord.root], t, beat * 0.9, 0.05);
      if (inBar === 4) honky(ctx, [chord.root - 5, chord.root + 7], t, beat * 0.9, 0.045);
      if (inBar === 2 || inBar === 6) honky(ctx, chord.voicing, t, beat * 0.7, 0.03);
      // Melodía sincopada (síncopas en el «y»).
      const syn = bar % 2 === 0 ? [0, 1, 3, 4, 5, 7] : [0, 2, 3, 5, 6];
      if (syn.includes(inBar) && chance(0.8) && !(bar % 4 === 3 && inBar >= 5)) {
        const m = melodyNote(chord, inBar % 2 === 0, 72, 88);
        honky(ctx, [m, m - 12 + (chance(0.3) ? 0 : 12)].slice(0, chance(0.35) ? 2 : 1), t, e * 1.4, 0.04);
      }
    },
    end(ctx, t, chord, beat) {
      honky(ctx, [chord.root - 12, chord.root], t, beat * 3, 0.05);
      honky(ctx, chord.voicing.map((m) => m + 12), t + 0.04, beat * 3, 0.035);
    },
  },
  {
    // L'Etoile: vals musette parisino con acordeón, en menor.
    name: 'etoile', bpm: 168, swing: 0.5, key: -2, gain: 1.1, eighths: 6,
    sections: [
      ['Am', 'Am', 'E7m', 'E7m', 'E7m', 'E7m', 'Am', 'Am'],
      ['Dm7', 'Dm7', 'Am', 'Am', 'E7m', 'E7m', 'Am', 'Am'],
      ['C', 'C', 'G7', 'G7', 'Dm7', 'E7m', 'Am', 'Am'],
      ['Am', 'A7s', 'Dm7', 'Dm7', 'Am', 'E7m', 'Am', 'E7m'],
    ],
    play(ctx, { inBar, bar, t, chord, beat }) {
      const e = beat / 2;
      // Um-pa-pa: bajo y acordeón corto.
      if (inBar === 0) bass(ctx, (chord.root > 40 ? chord.root - 12 : chord.root) + (bar % 2 ? 7 : 0), t, beat * 0.9, 0.2);
      if (inBar === 2 || inBar === 4) accordion(ctx, chord.voicing, t, beat * 0.45, 0.01);
      // Melodía de acordeón: corcheas que corren y notas largas al final de frase.
      const long = bar % 4 === 3;
      if (long ? inBar === 0 : chance(inBar % 2 ? 0.5 : 0.8)) {
        accordion(ctx, [melodyNote(chord, inBar % 2 === 0, 69, 86, A_MINOR)], t, long ? beat * 2.8 : e * 0.95, 0.03);
      }
      if (inBar === 0 || inBar === 3) brush(ctx, t, 0.08, 0.02);
    },
    end(ctx, t, chord, beat) {
      accordion(ctx, [...chord.voicing, chord.root + 36], t, beat * 4, 0.012);
      bass(ctx, chord.root - 12, t, beat * 3, 0.2);
    },
  },
  {
    // Boomerang: didgeridoo, palos de ritmo y kalimba.
    name: 'boomerang', bpm: 100, swing: 0.5, key: -4, gain: 1.4,
    sections: [
      ['Drone', 'Drone', 'Drone', 'Drone', 'Drone', 'Drone', 'Drone', 'Drone'],
    ],
    play(ctx, { inBar, bar, t, chord, beat }) {
      // Didgeridoo: un bordón por compás con pulsos de soplo.
      if (inBar === 0) didgeridoo(ctx, chord.root, t, beat * 4, bar);
      // Palos de ritmo.
      const sticks = bar % 2 === 0 ? [0, 2, 3, 4, 6] : [0, 2, 4, 5, 6, 7];
      if (sticks.includes(inBar)) rim(ctx, t, inBar % 2 ? 0.03 : 0.045);
      if (inBar === 0 || inBar === 4) kick(ctx, t, 0.12);
      if (chance(0.3)) shaker(ctx, t, 0.012);
      // Kalimba pentatónica.
      if (bar % 4 >= 1 && chance(inBar % 2 ? 0.3 : 0.55)) musicBox(ctx, melodyNote(chord, inBar % 2 === 0, 64, 81, PENTA), t, 0.04);
    },
    end(ctx, t, chord, beat) {
      didgeridoo(ctx, chord.root, t, beat * 4, 0);
      [0, 4, 7, 12].forEach((iv, i) => musicBox(ctx, chord.root + 36 + (iv === 4 ? 3 : iv), t + i * 0.1, 0.04));
    },
  },
];

let enabled = (() => { try { return localStorage.getItem(MUSIC_KEY) !== '0'; } catch { return true; } })();
const listeners = new Set<(on: boolean) => void>();

let bus: GainNode | null = null;
let reverb: ConvolverNode | null = null;
let dry: GainNode | null = null; // volumen del tema (seco y a la reverb)
let wetIn: GainNode | null = null;
let timer: ReturnType<typeof setInterval> | null = null;
let nextTime = 0;
let eighth = 0; // corcheas desde el inicio del tema
let theme: Theme = THEMES[0];
let themeStart = 0;
let section: string[] = THEMES[0].sections[0];
let ducked = false;

export const isMusicOn = () => enabled;
export function onMusicChange(f: (on: boolean) => void) {
  listeners.add(f);
  return () => { listeners.delete(f); };
}

// --- Estilo: temas vaporwave grabados (musicTracks.ts, por defecto) o la música generada de
// aquí (lounge, bossa, los temas de cada hotel…). Se recuerda en este navegador.
export type MusicStyle = 'vaporwave' | 'generated';
const STYLE_KEY = 'solares.musicStyle';
let style: MusicStyle = (() => { try { return localStorage.getItem(STYLE_KEY) === 'generated' ? 'generated' : 'vaporwave'; } catch { return 'vaporwave'; } })();
const styleSubs = new Set<() => void>();
export const musicStyle = () => style;
export const onMusicStyleChange = (f: () => void) => { styleSubs.add(f); return () => { styleSubs.delete(f); }; };
export function setMusicStyle(s: MusicStyle) {
  if (s === style) return;
  if (enabled) stopAny();
  style = s;
  try { localStorage.setItem(STYLE_KEY, s); } catch { /* sin almacenamiento */ }
  if (enabled) startAny();
  styleSubs.forEach((f) => f());
}
const startAny = () => (style === 'vaporwave' ? startTracks() : start());
const stopAny = () => (style === 'vaporwave' ? stopTracks() : stop());

export function setMusicOn(on: boolean) {
  enabled = on;
  try { localStorage.setItem(MUSIC_KEY, on ? '1' : '0'); } catch { /* sin almacenamiento */ }
  if (on) startAny(); else stopAny();
  listeners.forEach((f) => f(on));
}

// Arranca en cuanto el navegador deja sonar audio (primer clic), si está activada.
// (Tras cargar todo el módulo: si el audio ya está desbloqueado, arranca al momento.)
if (typeof window !== 'undefined') queueMicrotask(() => onAudioUnlocked(() => { if (enabled) startAny(); }));

function setup() {
  const core = audioCore();
  if (!core) return null;
  const { ctx, musicBus } = core;
  if (!bus) {
    bus = ctx.createGain();
    bus.gain.value = 0;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 3200;
    bus.connect(lp).connect(musicBus);
    // Reverberación de sala: ruido que se apaga en 2,5 s.
    reverb = ctx.createConvolver();
    const len = ctx.sampleRate * 2.5;
    const ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = ir.getChannelData(ch);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 3;
    }
    reverb.buffer = ir;
    const wet = ctx.createGain();
    wet.gain.value = 0.35;
    reverb.connect(wet).connect(lp);
    dry = ctx.createGain();
    dry.connect(bus);
    wetIn = ctx.createGain();
    wetIn.connect(reverb);
  }
  return core;
}

/** Empieza un tema en el instante t (al azar, distinto del que suena). */
function beginTheme(t: number, first = false) {
  const others = first ? THEMES : THEMES.filter((x) => x !== theme);
  theme = pick(others);
  key = theme.key;
  section = pick(theme.sections);
  eighth = 0;
  nextTime = t;
  themeStart = t;
  dry?.gain.setValueAtTime(theme.gain ?? 1, t);
  wetIn?.gain.setValueAtTime(theme.gain ?? 1, t);
}

function start() {
  const core = setup();
  if (!core || !bus || timer) return;
  const { ctx } = core;
  beginTheme(ctx.currentTime + 0.1, true);
  bus.gain.cancelScheduledValues(ctx.currentTime);
  bus.gain.setValueAtTime(bus.gain.value, ctx.currentTime);
  bus.gain.linearRampToValueAtTime(ducked ? VOLUME * 0.3 : VOLUME, ctx.currentTime + 3); // entra poco a poco
  timer = setInterval(schedule, 50);
}

/** Baja la música mientras alguien habla por el chat de voz. */
export function duckMusic(on: boolean) {
  duckTracks(on);
  if (on === ducked) return;
  ducked = on;
  const core = audioCore();
  if (!core || !bus || !timer) return;
  const { ctx } = core;
  bus.gain.cancelScheduledValues(ctx.currentTime);
  bus.gain.setValueAtTime(bus.gain.value, ctx.currentTime);
  bus.gain.linearRampToValueAtTime(on ? VOLUME * 0.3 : VOLUME, ctx.currentTime + (on ? 0.25 : 1.2));
}

function stop() {
  const core = audioCore();
  if (!core || !bus) return;
  const { ctx } = core;
  bus.gain.cancelScheduledValues(ctx.currentTime);
  bus.gain.setValueAtTime(bus.gain.value, ctx.currentTime);
  bus.gain.linearRampToValueAtTime(0, ctx.currentTime + 1);
  if (timer) clearInterval(timer);
  timer = null;
}

/** Programa todo lo que cae en los próximos 300 ms. */
function schedule() {
  const core = audioCore();
  if (!core) return;
  const { ctx } = core;
  while (nextTime < ctx.currentTime + 0.3) {
    const beat = 60 / theme.bpm;
    const per = theme.eighths ?? 8;
    const bar = Math.floor(eighth / per);
    const inBar = eighth % per;
    if (inBar === 0 && bar % 8 === 0 && bar > 0) {
      // Fin de sección: si el tema ya ha sonado bastante, acaba en su tónica y pasa a otro.
      if (nextTime - themeStart > THEME_SECONDS) {
        const t = nextTime;
        try { theme.end(ctx, t, C[theme.sections[0][0]], beat); } catch (err) { console.error(err); }
        beginTheme(t + GAP_SECONDS);
        continue;
      }
      section = pick(theme.sections);
    }
    // Un fallo en un tema no debe dejar el reloj parado (se repetiría sin fin).
    try { theme.play(ctx, { inBar, bar, t: nextTime, chord: C[section[bar % 8]], next: C[section[(bar + 1) % 8]], beat }); } catch (err) { console.error(err); }
    // Swing: la primera corchea de cada par dura theme.swing del pulso.
    nextTime += inBar % 2 === 0 ? beat * theme.swing : beat * (1 - theme.swing);
    eighth++;
  }
}

// --- Instrumentos -------------------------------------------------------------

function env(ctx: AudioContext, t: number, peak: number, dur: number, attack = 0.01) {
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(peak, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  return g;
}

function out(node: AudioNode, wet = true) {
  node.connect(dry!);
  if (wet) node.connect(wetIn!);
}

function noise(ctx: AudioContext, t: number, dur: number) {
  const core = audioCore();
  if (!core) return null;
  const src = ctx.createBufferSource();
  src.buffer = core.noiseBuf;
  src.start(t, Math.random() * 0.5);
  src.stop(t + dur + 0.05);
  return src;
}

/** Piano eléctrico tipo Rhodes: FM con índice que se apaga. */
function piano(ctx: AudioContext, notes: number[], t: number, dur: number, vel: number) {
  notes.forEach((m, i) => {
    const at = t + i * 0.012; // ligero arpegiado, como un dedo tras otro
    const f = hz(m);
    const car = ctx.createOscillator();
    const mod = ctx.createOscillator();
    const modGain = ctx.createGain();
    car.frequency.value = f;
    mod.frequency.value = f;
    modGain.gain.setValueAtTime(f * 1.2, at);
    modGain.gain.exponentialRampToValueAtTime(f * 0.08, at + 0.6);
    mod.connect(modGain).connect(car.frequency);
    const g = env(ctx, at, vel, dur, 0.008);
    car.connect(g);
    out(g);
    car.start(at); mod.start(at);
    car.stop(at + dur + 0.05); mod.stop(at + dur + 0.05);
  });
}

function bass(ctx: AudioContext, m: number, t: number, dur: number, gain = 0.22) {
  const o = ctx.createOscillator();
  o.type = 'triangle';
  o.frequency.value = hz(m);
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.setValueAtTime(900, t);
  lp.frequency.exponentialRampToValueAtTime(250, t + 0.25);
  const g = env(ctx, t, gain, dur, 0.006);
  o.connect(lp).connect(g);
  out(g, false);
  o.start(t);
  o.stop(t + dur + 0.05);
}

function brush(ctx: AudioContext, t: number, dur: number, gain: number) {
  const src = noise(ctx, t, dur);
  if (!src) return;
  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = 5500;
  bp.Q.value = 0.6;
  const g = env(ctx, t, gain, dur, dur * 0.4);
  src.connect(bp).connect(g);
  out(g, false);
}

function shaker(ctx: AudioContext, t: number, gain: number) {
  const src = noise(ctx, t, 0.07);
  if (!src) return;
  const hp = ctx.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.value = 6500;
  const g = env(ctx, t, gain, 0.07, 0.02);
  src.connect(hp).connect(g);
  out(g, false);
}

function rim(ctx: AudioContext, t: number, gain: number) {
  const src = noise(ctx, t, 0.05);
  if (!src) return;
  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = 2400;
  bp.Q.value = 4;
  const g = env(ctx, t, gain * 3, 0.05, 0.002);
  src.connect(bp).connect(g);
  out(g);
}

function kick(ctx: AudioContext, t: number, gain: number) {
  const o = ctx.createOscillator();
  o.frequency.setValueAtTime(120, t);
  o.frequency.exponentialRampToValueAtTime(45, t + 0.12);
  const g = env(ctx, t, gain, 0.35, 0.004);
  o.connect(g);
  out(g, false);
  o.start(t);
  o.stop(t + 0.4);
}

function conga(ctx: AudioContext, t: number, f: number, gain: number) {
  const o = ctx.createOscillator();
  o.frequency.setValueAtTime(f * 1.35, t);
  o.frequency.exponentialRampToValueAtTime(f, t + 0.04);
  const g = env(ctx, t, gain, 0.28, 0.003);
  o.connect(g);
  out(g);
  o.start(t);
  o.stop(t + 0.32);
}

/** Guitarra de nailon: triángulo con un filtro que se cierra rápido, rasgueo suave. */
function guitar(ctx: AudioContext, notes: number[], t: number, dur: number, vel: number) {
  notes.forEach((m, i) => {
    const at = t + i * 0.016;
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.value = hz(m);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(2600, at);
    lp.frequency.exponentialRampToValueAtTime(500, at + 0.3);
    const g = env(ctx, at, vel * 0.55, dur, 0.004);
    o.connect(lp).connect(g);
    out(g);
    o.start(at);
    o.stop(at + dur + 0.05);
  });
}

/** Flauta: seno con un poco de soplo y vibrato que entra tarde. */
function flute(ctx: AudioContext, m: number, t: number, dur: number) {
  const f = hz(m);
  const o = ctx.createOscillator();
  o.frequency.value = f;
  const vib = ctx.createOscillator();
  const vibGain = ctx.createGain();
  vib.frequency.value = 5;
  vibGain.gain.setValueAtTime(0, t);
  vibGain.gain.linearRampToValueAtTime(f * 0.006, t + Math.min(0.35, dur));
  vib.connect(vibGain).connect(o.frequency);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.045, t + 0.05);
  g.gain.setValueAtTime(0.045, t + Math.max(0.05, dur - 0.08));
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.12);
  o.connect(g);
  out(g);
  o.start(t); vib.start(t);
  o.stop(t + dur + 0.15); vib.stop(t + dur + 0.15);
  // Soplo al empezar la nota.
  const src = noise(ctx, t, 0.08);
  if (src) {
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = f * 2;
    bp.Q.value = 2;
    const ng = env(ctx, t, 0.01, 0.08, 0.02);
    src.connect(bp).connect(ng);
    out(ng);
  }
}

/** Steel drum: parciales armónicos que se apagan rápido, el agudo antes. */
function pan(ctx: AudioContext, m: number, t: number, vel: number) {
  const f = hz(m);
  [[1, 1, 0.9], [2, 0.45, 0.5], [3, 0.18, 0.3], [4.02, 0.08, 0.2]].forEach(([mul, amp, dur]) => {
    const o = ctx.createOscillator();
    o.frequency.value = f * mul;
    const g = env(ctx, t, vel * amp, dur, 0.003);
    o.connect(g);
    out(g);
    o.start(t);
    o.stop(t + dur + 0.05);
  });
}

/** Pad: dos sierras desafinadas por nota, filtradas, que entran y salen despacio. */
function pad(ctx: AudioContext, notes: number[], t: number, dur: number) {
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 1000;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(0.012, t + Math.min(0.8, dur * 0.3));
  g.gain.setValueAtTime(0.012, t + dur * 0.8);
  g.gain.linearRampToValueAtTime(0, t + dur + 0.6);
  lp.connect(g);
  out(g);
  notes.forEach((m) => {
    [-6, 6].forEach((cents) => {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = hz(m);
      o.detune.value = cents;
      o.connect(lp);
      o.start(t);
      o.stop(t + dur + 0.7);
    });
  });
}

/** Charles: ruido muy agudo; «open» lo deja sonar más. */
function hat(ctx: AudioContext, t: number, gain: number, open = 0.04) {
  const src = noise(ctx, t, open);
  if (!src) return;
  const hp = ctx.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.value = 8500;
  const g = env(ctx, t, gain, open, 0.002);
  src.connect(hp).connect(g);
  out(g, false);
}

function snare(ctx: AudioContext, t: number, gain: number) {
  const src = noise(ctx, t, 0.18);
  if (src) {
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1900;
    bp.Q.value = 0.8;
    const g = env(ctx, t, gain, 0.18, 0.002);
    src.connect(bp).connect(g);
    out(g);
  }
  const o = ctx.createOscillator();
  o.frequency.setValueAtTime(230, t);
  o.frequency.exponentialRampToValueAtTime(170, t + 0.05);
  const g2 = env(ctx, t, gain * 0.8, 0.09, 0.002);
  o.connect(g2);
  out(g2, false);
  o.start(t);
  o.stop(t + 0.12);
}

/** Cuerdas: como el pad, pero más brillantes y con vibrato lento. */
function strings(ctx: AudioContext, notes: number[], t: number, dur: number) {
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 2200;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(0.008, t + Math.min(0.6, dur * 0.3));
  g.gain.setValueAtTime(0.008, t + dur * 0.75);
  g.gain.linearRampToValueAtTime(0, t + dur + 0.5);
  lp.connect(g);
  out(g);
  const vib = ctx.createOscillator();
  const vibGain = ctx.createGain();
  vib.frequency.value = 4.8;
  vibGain.gain.value = 7; // centésimas
  vib.connect(vibGain);
  vib.start(t);
  vib.stop(t + dur + 0.6);
  notes.forEach((m) => {
    [-8, 8].forEach((cents) => {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = hz(m);
      o.detune.value = cents;
      vibGain.connect(o.detune);
      o.connect(lp);
      o.start(t);
      o.stop(t + dur + 0.6);
    });
  });
}

/** Caja de música / celesta: seno con un parcial agudo que se apaga enseguida. */
function musicBox(ctx: AudioContext, m: number, t: number, vel: number) {
  const f = hz(m);
  [[1, 1, 1.4], [4, 0.25, 0.25], [6.2, 0.08, 0.12]].forEach(([mul, amp, dur]) => {
    const o = ctx.createOscillator();
    o.frequency.value = f * mul;
    const g = env(ctx, t, vel * amp, dur, 0.002);
    o.connect(g);
    out(g);
    o.start(t);
    o.stop(t + dur + 0.05);
  });
}

/** Órgano: parciales armónicos, ataque corto. */
function organ(ctx: AudioContext, notes: number[], t: number, dur: number, vel: number) {
  notes.forEach((m) => {
    const f = hz(m);
    [[1, 1], [2, 0.5], [3, 0.3]].forEach(([mul, amp]) => {
      const o = ctx.createOscillator();
      o.frequency.value = f * mul;
      const g = env(ctx, t, vel * amp, dur, 0.008);
      o.connect(g);
      out(g);
      o.start(t);
      o.stop(t + dur + 0.05);
    });
  });
}

/** Clavinet: pulso estrecho con filtro que se cierra en seco. */
function clav(ctx: AudioContext, notes: number[], t: number, dur: number, vel: number) {
  notes.forEach((m, i) => {
    const at = t + i * 0.004;
    const o = ctx.createOscillator();
    o.type = 'square';
    o.frequency.value = hz(m);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 3;
    bp.frequency.setValueAtTime(2400, at);
    bp.frequency.exponentialRampToValueAtTime(700, at + 0.12);
    const g = env(ctx, at, vel, dur, 0.002);
    o.connect(bp).connect(g);
    out(g);
    o.start(at);
    o.stop(at + dur + 0.05);
  });
}

/** Instrumento de viento con lengüeta (melódica / trompeta con sordina): sierra filtrada. */
function reed(ctx: AudioContext, m: number, t: number, dur: number, cutoff: number, q: number, vel: number) {
  const f = hz(m);
  const o = ctx.createOscillator();
  o.type = 'sawtooth';
  o.frequency.value = f;
  const vib = ctx.createOscillator();
  const vibGain = ctx.createGain();
  vib.frequency.value = 5.2;
  vibGain.gain.setValueAtTime(0, t);
  vibGain.gain.linearRampToValueAtTime(f * 0.005, t + Math.min(0.4, dur));
  vib.connect(vibGain).connect(o.frequency);
  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = cutoff;
  bp.Q.value = q;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vel, t + 0.04);
  g.gain.setValueAtTime(vel, t + Math.max(0.04, dur - 0.06));
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.1);
  o.connect(bp).connect(g);
  out(g);
  o.start(t); vib.start(t);
  o.stop(t + dur + 0.15); vib.stop(t + dur + 0.15);
}
const melodica = (ctx: AudioContext, m: number, t: number, dur: number) => reed(ctx, m, t, dur, 1500, 0.9, 0.05);
const trumpet = (ctx: AudioContext, m: number, t: number, dur: number) => reed(ctx, m, t, dur, 1100, 2.2, 0.07);

/** Chiptune: onda pura sin filtro, cortada en seco. */
function chip(ctx: AudioContext, m: number, t: number, dur: number, vel: number, type: OscillatorType) {
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.value = hz(m);
  const g = ctx.createGain();
  g.gain.setValueAtTime(vel, t);
  g.gain.setValueAtTime(vel, t + dur * 0.7);
  g.gain.linearRampToValueAtTime(0, t + dur);
  o.connect(g);
  out(g, false);
  o.start(t);
  o.stop(t + dur + 0.02);
}

/** Guitarra hawaiana: nota que llega deslizándose desde abajo, con vibrato. */
function slide(ctx: AudioContext, m: number, t: number, dur: number) {
  const f = hz(m);
  const o = ctx.createOscillator();
  o.type = 'triangle';
  o.frequency.setValueAtTime(f * 0.94, t);
  o.frequency.exponentialRampToValueAtTime(f, t + 0.12);
  const vib = ctx.createOscillator();
  const vibGain = ctx.createGain();
  vib.frequency.value = 5.5;
  vibGain.gain.setValueAtTime(0, t);
  vibGain.gain.linearRampToValueAtTime(f * 0.008, t + Math.min(0.5, dur));
  vib.connect(vibGain).connect(o.frequency);
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 2500;
  const g = env(ctx, t, 0.06, dur + 0.3, 0.02);
  o.connect(lp).connect(g);
  out(g);
  o.start(t); vib.start(t);
  o.stop(t + dur + 0.35); vib.stop(t + dur + 0.35);
}

/** Tanpura: cuerda punteada con mucho sostén y un zumbido brillante. */
function pluckDrone(ctx: AudioContext, m: number, t: number, dur: number) {
  const o = ctx.createOscillator();
  o.type = 'sawtooth';
  o.frequency.value = hz(m);
  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.Q.value = 1.5;
  bp.frequency.setValueAtTime(1800, t);
  bp.frequency.exponentialRampToValueAtTime(700, t + dur);
  const g = env(ctx, t, 0.018, dur, 0.01);
  o.connect(bp).connect(g);
  out(g);
  o.start(t);
  o.stop(t + dur + 0.05);
}

/** Sitar: cuerda brillante con resonancia aguda y un pequeño bend hacia arriba. */
function sitar(ctx: AudioContext, m: number, t: number, dur: number) {
  const f = hz(m);
  const o = ctx.createOscillator();
  o.type = 'sawtooth';
  o.frequency.setValueAtTime(f * (chance(0.3) ? 0.944 : 1), t);
  o.frequency.exponentialRampToValueAtTime(f, t + 0.08);
  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.Q.value = 6;
  bp.frequency.setValueAtTime(f * 6, t);
  bp.frequency.exponentialRampToValueAtTime(f * 2, t + dur);
  const g = env(ctx, t, 0.08, dur + 0.3, 0.003);
  o.connect(bp).connect(g);
  out(g);
  o.start(t);
  o.stop(t + dur + 0.35);
}

/** Tabla grave («ge»): golpe que sube de tono. */
function tablaLow(ctx: AudioContext, t: number, gain: number) {
  const o = ctx.createOscillator();
  o.frequency.setValueAtTime(75, t);
  o.frequency.exponentialRampToValueAtTime(115, t + 0.18);
  const g = env(ctx, t, gain, 0.4, 0.004);
  o.connect(g);
  out(g);
  o.start(t);
  o.stop(t + 0.45);
}

/** Marimba: seno con su parcial (4×) que se apaga antes. */
function marimba(ctx: AudioContext, m: number, t: number, vel: number) {
  const f = hz(m);
  [[1, 1, 0.5], [3.9, 0.2, 0.08]].forEach(([mul, amp, dur]) => {
    const o = ctx.createOscillator();
    o.frequency.value = f * mul;
    const g = env(ctx, t, vel * amp, dur, 0.002);
    o.connect(g);
    out(g);
    o.start(t);
    o.stop(t + dur + 0.05);
  });
}

/** Koto: cuerda punteada que baja un pelo de tono al soltarse. */
function koto(ctx: AudioContext, m: number, t: number, vel: number) {
  const f = hz(m);
  const o = ctx.createOscillator();
  o.type = 'triangle';
  o.frequency.setValueAtTime(f * 1.01, t);
  o.frequency.exponentialRampToValueAtTime(f, t + 0.05);
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.setValueAtTime(4000, t);
  lp.frequency.exponentialRampToValueAtTime(900, t + 0.5);
  const g = env(ctx, t, vel, 1.3, 0.002);
  o.connect(lp).connect(g);
  out(g);
  o.start(t);
  o.stop(t + 1.35);
}

/** Shakuhachi: flauta con mucho soplo. */
function shakuhachi(ctx: AudioContext, m: number, t: number, dur: number) {
  flute(ctx, m, t, dur);
  const src = noise(ctx, t, dur);
  if (!src) return;
  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = hz(m) * 2;
  bp.Q.value = 1.2;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.012, t + 0.1);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(bp).connect(g);
  out(g);
}

/** Clave (clavecín): cuerda pinzada muy brillante y corta. */
function harpsichord(ctx: AudioContext, m: number, t: number, dur: number, vel: number) {
  const f = hz(m);
  [1, 2].forEach((mul) => {
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.value = f * mul;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(6000, t);
    lp.frequency.exponentialRampToValueAtTime(1400, t + 0.25);
    const g = env(ctx, t, vel * (mul === 1 ? 0.5 : 0.18), Math.max(0.3, dur), 0.002);
    o.connect(lp).connect(g);
    out(g);
    o.start(t);
    o.stop(t + Math.max(0.3, dur) + 0.05);
  });
}

/** Piano de cantina: dos pianos FM un poco desafinados entre sí. */
function honky(ctx: AudioContext, notes: number[], t: number, dur: number, vel: number) {
  piano(ctx, notes, t, dur, vel);
  const k = key;
  key = k + 0.12; // unas centésimas por encima
  piano(ctx, notes, t + 0.004, dur, vel * 0.5);
  key = k;
}

/** Acordeón musette: tres lengüetas desafinadas (el «trémolo» parisino). */
function accordion(ctx: AudioContext, notes: number[], t: number, dur: number, vel: number) {
  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = 1700;
  bp.Q.value = 0.7;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vel, t + 0.03);
  g.gain.setValueAtTime(vel, t + Math.max(0.03, dur - 0.05));
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.08);
  bp.connect(g);
  out(g);
  notes.forEach((m) => {
    [-14, 0, 14].forEach((cents) => {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = hz(m);
      o.detune.value = cents;
      o.connect(bp);
      o.start(t);
      o.stop(t + dur + 0.1);
    });
  });
}

/** Didgeridoo: bordón grave con un formante que se abre y cierra al ritmo del soplo. */
function didgeridoo(ctx: AudioContext, m: number, t: number, dur: number, bar: number) {
  const o = ctx.createOscillator();
  o.type = 'sawtooth';
  o.frequency.value = hz(m - 12);
  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.Q.value = 5;
  const steps = 8;
  bp.frequency.setValueAtTime(400, t);
  for (let i = 1; i <= steps; i++) {
    const open = (bar + i) % 3 === 0 ? 900 : i % 2 ? 380 : 600;
    bp.frequency.linearRampToValueAtTime(open, t + (dur * i) / steps);
  }
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.09, t + 0.08);
  g.gain.setValueAtTime(0.09, t + dur - 0.1);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.05);
  o.connect(bp).connect(g);
  out(g, false);
  o.start(t);
  o.stop(t + dur + 0.1);
}

function vibes(ctx: AudioContext, m: number, t: number) {
  const o = ctx.createOscillator();
  o.frequency.value = hz(m);
  const trem = ctx.createOscillator();
  const tremGain = ctx.createGain();
  trem.frequency.value = 5.5;
  tremGain.gain.value = 0.015;
  const g = env(ctx, t, 0.035, 2.2, 0.005);
  trem.connect(tremGain).connect(g.gain);
  o.connect(g);
  out(g);
  o.start(t); trem.start(t);
  o.stop(t + 2.3); trem.stop(t + 2.3);
}

// En desarrollo, para probar: __music.play('bossa') salta a ese tema; __music.finish() lo acaba.
if (import.meta.env.DEV && typeof window !== 'undefined') {
  (window as unknown as { __music: unknown }).__music = {
    themes: THEMES.map((x) => x.name),
    get current() { return theme.name; },
    /** Acaba el tema al final de la sección en curso. */
    finish() { themeStart = -1e9; },
    /** Prueba el final de cada tema (sin cambiar el que suena). */
    ends() { const core = audioCore(); if (core) THEMES.forEach((x) => x.end(core.ctx, core.ctx.currentTime + 0.1, C[x.sections[0][0]], 60 / x.bpm)); },
    play(name: string) {
      const core = audioCore();
      const th = THEMES.find((x) => x.name === name);
      if (!core || !th) return;
      theme = th; key = th.key; section = th.sections[0]; eighth = 0;
      nextTime = themeStart = core.ctx.currentTime + 0.1;
      dry?.gain.setValueAtTime(th.gain ?? 1, nextTime);
      wetIn?.gain.setValueAtTime(th.gain ?? 1, nextTime);
    },
  };
}

// En desarrollo, al recargar este módulo en caliente, se para la música vieja.
if (import.meta.hot) {
  import.meta.hot.dispose(() => { if (timer) clearInterval(timer); timer = null; });
}
