// Que ningún idioma se quede a medias: todas las claves, todas las frases sueltas del código y el
// tablero, con los mismos huecos ({m}, {who}…) que el original.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BOARDS, getBoard } from '../boards';
import { money } from '../ui/format';
import { tr, type Key } from '../ui/i18n';
import { LANGS, LOCALES } from './langs';
import phrasesEsEn from './phrases.es-en.json';

// (Los mismos huecos, aunque alguno salga dos veces: «…hasta que {who} vuelva» en alemán.)
const holes = (s: string) => [...new Set([...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]))].sort().join(',');

// Las frases sueltas, sacadas del código como en el script con que se hizo phrases.es-en.json:
// tr('…', '…'), phrase(lang, '…', '…'), notice(r, '…', '…'), y los pares de la IA.
const STR = String.raw`('(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*")`;
const lit = (s: string) => (0, eval)(s) as string;
function phrasesInCode(): Map<string, string> {
  const out = new Map<string, string>();
  const add = (es: string, en: string) => { if (/[A-Za-zÁÉÍÓÚáéíóúñÑ]/.test(es) && !out.has(es)) out.set(es, en); };
  const files = ['src/ui/PayTray.tsx', 'src/ui/Landing.tsx', 'src/ui/HistoryModal.tsx', 'src/ui/LiveNow.tsx', 'src/ui/RulesModal.tsx', 'src/ui/ChatPanel.tsx', 'src/ui/VoiceControls.tsx', 'src/ui/BoardView.tsx', 'server/bot.ts', 'server/index.ts'];
  for (const f of files) {
    const s = readFileSync(f, 'utf8');
    const call = new RegExp(String.raw`\b(?:tr|phrase\(\s*\w+\s*,|notice\(\s*r\s*,|allLangs\()\s*\(?\s*` + STR + String.raw`\s*,\s*` + STR, 'g');
    for (const m of s.matchAll(call)) add(lit(m[1]), lit(m[2]));
    if (f === 'server/bot.ts') for (const m of s.matchAll(new RegExp(String.raw`\[\s*` + STR + String.raw`\s*,\s*` + STR + String.raw`\s*\]`, 'g'))) add(lit(m[1]), lit(m[2]));
  }
  return out;
}

describe('idiomas', () => {
  it('en Oro Negro el dinero es siempre en dólares, sea cual sea el idioma', () => {
    for (const lang of LANGS) {
      const B = getBoard('oro-negro', lang);
      expect(money(B, 1500, lang)).toMatch(/^\$1.?500$/);
      expect(B.currency.symbol).toBe('$');
    }
  });

  it('la lista de frases sueltas está al día con el código', () => {
    // (Si falla: hay frases nuevas o cambiadas; actualiza src/i18n/phrases.es-en.json y las traducciones.)
    expect(Object.fromEntries(phrasesInCode())).toEqual(phrasesEsEn);
  });

  for (const lang of ['fr', 'de', 'it', 'pt'] as const) {
    describe(lang, () => {
      const L = LOCALES[lang]!;
      it('tiene todas las claves, con sus huecos', () => {
        const missing: string[] = [];
        const bad: string[] = [];
        for (const k of allKeys()) {
          const v = L.keys[k];
          if (!v) missing.push(k);
          else if (holes(v) !== holes(tr('es', k))) bad.push(k);
        }
        expect(missing).toEqual([]);
        expect(bad).toEqual([]);
      });
      it('tiene todas las frases sueltas, con sus huecos', () => {
        const missing = Object.keys(phrasesEsEn).filter((es) => !L.phrases[es]);
        const bad = Object.keys(phrasesEsEn).filter((es) => L.phrases[es] && holes(L.phrases[es]) !== holes(es));
        expect(missing).toEqual([]);
        expect(bad).toEqual([]);
      });
      it('tiene Oro Negro entero', () => {
        const b = BOARDS.find((x) => x.id === 'oro-negro')!;
        const t = L.boards['oro-negro'];
        expect(b.squares.filter((s) => !t?.names?.[s.id]).map((s) => s.id)).toEqual([]);
        expect(Object.keys(b.cardText).filter((c) => !t?.cards?.[c] || holes(t.cards[c]) !== holes(b.cardText[c]))).toEqual([]);
        expect(Object.keys(b.deckNames).filter((d) => !t?.decks?.[d])).toEqual([]);
      });
    });
  }
});

/** Todas las claves de la interfaz (las de la tabla en español). */
function allKeys(): Key[] {
  const s = readFileSync('src/ui/i18n.ts', 'utf8');
  const blk = s.slice(s.indexOf('const es = {'), s.indexOf('export type Key'));
  return [...blk.matchAll(/^\s+(?:'([\w.]+)'|(\w+)):/gm)].map((m) => (m[1] ?? m[2]) as Key);
}
