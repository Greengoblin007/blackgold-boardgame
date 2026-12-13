// Idiomas de Oro Negro (como en Hotel): español, inglés, francés, alemán, italiano y portugués.
// Sin React: lo usan la interfaz, los tableros y el servidor (avisos del chat y frases de la IA).
//
// - Los textos con nombre (`Key`) están en las tablas de src/ui/i18n.ts (es, en) y en las de
//   src/i18n/locales/<idioma>.ts (`keys`).
// - Las frases sueltas que se escriben en el código en español y en inglés (`phrase(lang, es, en)`)
//   se traducen a los demás idiomas buscando por el español en `phrases` de esas mismas tablas.
// - Los tableros traen sus nombres y tarjetas traducidos en `boards`.

import de from './locales/de';
import en from './locales/en';
import fr from './locales/fr';
import it from './locales/it';
import pt from './locales/pt';
import type { Locale } from './locales/types';

export const LANGS = ['es', 'en', 'fr', 'de', 'it', 'pt'] as const;
export type Lang = (typeof LANGS)[number];
export const LANG_NAMES: Record<Lang, string> = { es: 'Español', en: 'English', fr: 'Français', de: 'Deutsch', it: 'Italiano', pt: 'Português' };
export const isLang = (v: unknown): v is Lang => LANGS.includes(v as Lang);

/** Cómo se escriben los números en cada idioma (1.500 / 1,500 / 1 500). */
export const NUMBER_LOCALE: Record<Lang, string> = { es: 'es-ES', en: 'en-GB', fr: 'fr-FR', de: 'de-DE', it: 'it-IT', pt: 'pt-PT' };

/** Las tablas de los idiomas que no son el español (el inglés solo trae los tableros). */
export const LOCALES: Partial<Record<Lang, Locale>> = { en, fr, de, it, pt };

/** Los dos puntos tras una etiqueta («Países: …»): en francés, con un espacio que no se parte delante. */
export const colon = (lang: Lang) => (lang === 'fr' ? '\u00a0: ' : ': ');

/** Rellena una plantilla '{who} compra…' con sus datos. */
export const fill = (s: string, p: Record<string, string | number> = {}) => s.replace(/\{(\w+)\}/g, (m, k) => (k in p ? String(p[k]) : m));

/** Una frase escrita en el código en español e inglés, en el idioma pedido (si falta, en inglés). */
export function phrase(lang: Lang, es: string, en: string, p?: Record<string, string | number>): string {
  const s = lang === 'es' ? es : lang === 'en' ? en : LOCALES[lang]?.phrases[es] ?? en;
  return p ? fill(s, p) : s;
}

/** La misma frase en todos los idiomas (los mensajes que manda el servidor al chat). */
export const allLangs = (es: string, en: string, p?: Record<string, string | number>) =>
  Object.fromEntries(LANGS.map((l) => [l, phrase(l, es, en, p)])) as Record<Lang, string>;
