// Nombres de las IA (sin repetir dentro de una sala), en cada idioma, como en Hotel: el mismo
// orden en todos, así al cambiar de idioma cada IA pasa a su equivalente. Los que valen en
// cualquier idioma (Ada, Turing, Lovelace, Bit, Byte, Nano) se quedan igual; los demás tienen el
// suyo. Ninguno contiene a otro (se sustituyen como texto en el chat).

import type { Lang } from '../i18n/langs';

export const BOT_NAMES: Record<Lang, readonly string[]> = {
  es: ['Robotina', 'Bit', 'Chispa', 'Nano', 'Turing', 'Ada', 'Píxel', 'Circuito', 'Byte', 'Lovelace'],
  en: ['Robotta', 'Bit', 'Sparky', 'Nano', 'Turing', 'Ada', 'Pixie', 'Circuitry', 'Byte', 'Lovelace'],
  fr: ['Robotine', 'Bit', 'Étincelle', 'Nano', 'Turing', 'Ada', 'Pixelle', 'Circuiterie', 'Byte', 'Lovelace'],
  de: ['Robotinchen', 'Bit', 'Funke', 'Nano', 'Turing', 'Ada', 'Pixelchen', 'Schaltkreis', 'Byte', 'Lovelace'],
  it: ['Robottina', 'Bit', 'Scintilla', 'Nano', 'Turing', 'Ada', 'Pixelina', 'Circuitino', 'Byte', 'Lovelace'],
  pt: ['Robotinha', 'Bit', 'Faísca', 'Nano', 'Turing', 'Ada', 'Pixelinha', 'Circuitinho', 'Byte', 'Lovelace'],
};

/** Un nombre de IA al azar (en `lang`) que no lleve nadie de la sala, en ningún idioma. */
export function botName(taken: string[], lang: Lang = 'es'): string {
  const used = (i: number) => taken.some((t) => Object.values(BOT_NAMES).some((l) => l[i].toLowerCase() === t.toLowerCase()));
  const free = BOT_NAMES[lang].filter((_, i) => !used(i));
  return free[Math.floor(Math.random() * free.length)] ?? `IA ${taken.length + 1}`;
}

/** La misma IA en `lang` (o el nombre tal cual si no es de IA). */
export function botNameIn(name: string, lang: Lang): string {
  for (const l of Object.values(BOT_NAMES)) {
    const i = l.indexOf(name);
    if (i >= 0) return BOT_NAMES[lang][i];
  }
  return name;
}

/** Cambia en un texto (el chat) los nombres de IA de otros idiomas por los de `lang`. */
export function localizeBots(text: string, lang: Lang): string {
  for (const [l, names] of Object.entries(BOT_NAMES)) {
    if (l === lang) continue;
    names.forEach((n, i) => { if (n !== BOT_NAMES[lang][i] && text.includes(n)) text = text.split(n).join(BOT_NAMES[lang][i]); });
  }
  return text;
}
