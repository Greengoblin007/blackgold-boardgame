// Registro de tableros: para añadir una edición, crea su JSON en boards/editions/ y añádela aquí.

import std40 from '../../boards/layouts/std40.json';
import puertoAlbar from '../../boards/editions/puerto-albar.json';
import orbital from '../../boards/editions/orbital.json';
import oroNegro from '../../boards/editions/oro-negro.json';
import { LOCALES, type Lang } from '../i18n/langs';
import type { Board, Edition, Layout, SquareKind } from './types';

/** Iconos de las casillas especiales, si la edición no trae los suyos. */
const ICONS: Partial<Record<SquareKind, string>> = {
  start: '➜', jail: '⛓', rest: '☀', goToJail: '👮', tax: '💰', transit: '🚉', utility: '⚡',
};

export const LAYOUTS: Record<string, Layout> = { std40: std40 as Layout };
export const EDITIONS: Edition[] = [puertoAlbar as Edition, orbital as Edition, oroNegro as Edition];

export function resolveBoard(edition: Edition, layout: Layout): Board {
  const groups = Object.fromEntries(
    layout.groups.map((g) => [g.id, { ...g, color: edition.groupColors?.[g.id] ?? g.color }]),
  );
  const groupSquares: Record<string, number[]> = {};
  layout.squares.forEach((s, i) => {
    if (s.group) (groupSquares[s.group] ??= []).push(i);
  });
  return {
    id: edition.id,
    title: edition.title,
    description: edition.description ?? '',
    language: edition.language,
    currency: edition.currency,
    layout,
    squares: layout.squares.map((s) => ({ ...s, name: edition.names[s.id] ?? s.id })),
    groups,
    groupSquares,
    jailIndex: layout.squares.findIndex((s) => s.kind === 'jail'),
    deckNames: edition.decks,
    icons: { ...ICONS, ...edition.icons },
    flags: edition.flags ?? {},
    cardText: edition.cards,
    cards: Object.fromEntries(Object.values(layout.decks).flat().map((c) => [c.id, c])),
  };
}

export const BOARDS: Board[] = EDITIONS.map((e) => resolveBoard(e, LAYOUTS[e.layout]));
/** De momento se juega siempre en Oro Negro (los otros tableros siguen aquí, por si acaso, y para
 *  poder continuar las partidas que ya se jugaban en ellos). */
export const DEFAULT_BOARD = 'oro-negro';

const byId = new Map(BOARDS.map((b) => [b.id, b]));
export const isBoardId = (id: unknown): id is string => typeof id === 'string' && byId.has(id);

// --- Tableros traducidos ----------------------------------------------------------
// Cada edición está escrita en su idioma; si el de la interfaz es otro y hay traducción
// (src/i18n/locales), los nombres, mazos y tarjetas salen en él. La mecánica es la misma.

/** Idioma en que se piden los tableros (el de la interfaz; el servidor, el de cada edición). */
let boardLang: Lang | null = null;
export const setBoardLang = (l: Lang) => { boardLang = l; };
const translated = new Map<string, Board>();

function inLang(b: Board, lang: Lang): Board {
  const text = lang === b.language ? undefined : LOCALES[lang]?.boards[b.id];
  if (!text) return b;
  const key = `${b.id}:${lang}`;
  let t = translated.get(key);
  if (!t) {
    t = {
      ...b,
      language: lang,
      title: text.title ?? b.title,
      description: text.description ?? b.description,
      squares: b.squares.map((s) => ({ ...s, name: text.names?.[s.id] ?? s.name })),
      deckNames: { ...b.deckNames, ...text.decks },
      cardText: { ...b.cardText, ...text.cards },
    };
    translated.set(key, t);
  }
  return t;
}

/** El tablero `id`, en `lang` (o en el idioma de la interfaz) si hay traducción. */
export function getBoard(id: string, lang: Lang | null = boardLang): Board {
  const b = byId.get(id);
  if (!b) throw new Error(`Tablero desconocido: ${id}`);
  return lang ? inLang(b, lang) : b;
}

/** Problemas de un tablero (vacío si está bien). Lo comprueban los tests. */
export function validateBoard(edition: Edition, layout: Layout | undefined): string[] {
  if (!layout) return [`${edition.id}: no existe el layout ${edition.layout}`];
  const errs: string[] = [];
  const e = (m: string) => errs.push(`${edition.id}: ${m}`);
  if (layout.squares.length !== 40) e(`el layout tiene ${layout.squares.length} casillas`);
  if (!layout.denominations?.includes(1)) e('entre los billetes tiene que estar el de 1');
  const notesTotal = Object.entries(layout.startingNotes ?? {}).reduce((s, [d, n]) => s + Number(d) * n, 0);
  if (notesTotal !== layout.startingCash) e(`los billetes iniciales suman ${notesTotal}, no ${layout.startingCash}`);
  for (const d of Object.keys(layout.startingNotes ?? {})) if (!layout.denominations?.includes(Number(d))) e(`no hay billetes de ${d}`);
  const ids = new Set(layout.squares.map((s) => s.id));
  if (ids.size !== layout.squares.length) e('hay ids de casilla repetidos');
  for (const k of ['start', 'jail', 'goToJail'] as const)
    if (layout.squares.filter((s) => s.kind === k).length !== 1) e(`debe haber exactamente una casilla ${k}`);
  if (layout.squares[0]?.kind !== 'start') e('la casilla 0 debe ser la salida');
  const groupIds = new Set(layout.groups.map((g) => g.id));
  for (const s of layout.squares) {
    if (!edition.names[s.id]) e(`falta el nombre de ${s.id}`);
    if (s.kind === 'property') {
      if (!s.group || !groupIds.has(s.group)) e(`${s.id}: grupo desconocido`);
      if (s.rent?.length !== 6) e(`${s.id}: la propiedad necesita 6 alquileres`);
    }
    if (s.kind === 'transit' && s.rent?.length !== layout.squares.filter((q) => q.kind === 'transit').length)
      e(`${s.id}: un alquiler por cada transporte`);
    if (s.kind === 'utility' && s.diceMultiplier?.length !== layout.squares.filter((q) => q.kind === 'utility').length)
      e(`${s.id}: un multiplicador por cada compañía`);
    if (['property', 'transit', 'utility'].includes(s.kind) && !(s.price! > 0)) e(`${s.id}: sin precio`);
    if (s.kind === 'card' && !layout.decks[s.deck ?? '']) e(`${s.id}: mazo desconocido`);
  }
  for (const [deck, cards] of Object.entries(layout.decks)) {
    if (!edition.decks[deck]) e(`falta el nombre del mazo ${deck}`);
    for (const c of cards) {
      if (!edition.cards[c.id]) e(`falta el texto de la tarjeta ${c.id}`);
      if (c.effect.type === 'moveTo' && !ids.has(c.effect.square)) e(`${c.id}: casilla desconocida`);
    }
  }
  return errs;
}
