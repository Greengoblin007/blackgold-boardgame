// Formato de dinero, tarjetas y registro según el tablero y el idioma de la interfaz.

import { NUMBER_LOCALE } from '../i18n/langs';
import type { Board } from '../boards/types';
import type { GameState, LogEntry } from '../engine/engine';
import { fill, hasKey, tr, type Lang } from './i18n';

export function money(B: Board, amount: number, lang: Lang): string {
  const n = grouped(amount * B.currency.scale, lang);
  return B.currency.position === 'prefix' ? `${B.currency.symbol}${n}` : `${n} ${B.currency.symbol}`;
}

/** Separador de miles de cada idioma (el que usa Intl con cifras grandes: «.», «,», espacio…). */
const sepOf = new Map<Lang, string>();
/** La cifra con su separador de miles siempre (en español y portugués, Intl no lo pone a las de
 *  cuatro cifras: «1500»; aquí, «1.500»). */
function grouped(v: number, lang: Lang): string {
  let sep = sepOf.get(lang);
  if (sep === undefined) {
    sep = new Intl.NumberFormat(NUMBER_LOCALE[lang]).formatToParts(10_000_000).find((p) => p.type === 'group')?.value ?? ',';
    sepOf.set(lang, sep);
  }
  const digits = String(Math.round(Math.abs(v))).replace(/\B(?=(\d{3})+(?!\d))/g, sep);
  return v < 0 ? `-${digits}` : digits;
}

/** Texto de una tarjeta (en el idioma de la edición) con sus importes. */
export function cardText(B: Board, id: string, lang: Lang): string {
  const e = B.cards[id].effect as Record<string, unknown>;
  const m = (k: string) => (typeof e[k] === 'number' ? money(B, e[k] as number, lang) : '');
  return fill(B.cardText[id], {
    amount: m('amount'),
    perHouse: m('perHouse'),
    perHotel: m('perHotel'),
    steps: Math.abs(Number(e.steps ?? 0)),
    mult: Number(e.diceMultiplier ?? 0),
    square: typeof e.square === 'string' ? B.squares.find((s) => s.id === e.square)!.name : '',
  });
}

export function logLine(G: GameState, B: Board, e: LogEntry, lang: Lang): string {
  const p: Record<string, string | number> = {};
  for (const [k, v] of Object.entries(e.p ?? {})) {
    if (typeof v !== 'object') p[k] = v;
    else if ('m' in v) p[k] = money(B, v.m, lang);
    else if ('sq' in v) p[k] = B.squares[v.sq].name;
    else if ('pl' in v) p[k] = G.players[v.pl]?.name ?? '?';
    else if ('card' in v) p[k] = cardText(B, v.card, lang);
  }
  // `pl` (quien hace la jugada) va como número; los demás jugadores, como { pl }.
  if (typeof e.p?.pl === 'number') p.pl = G.players[e.p.pl].name;
  const key = e.k === 'bankrupt' && e.p?.to ? 'log.bankruptTo' : `log.${e.k}`;
  return hasKey(key) ? tr(lang, key, p) : e.k;
}

export function errorText(code: string, lang: Lang): string {
  const key = `err.${code}`;
  return hasKey(key) ? tr(lang, key) : tr(lang, 'err.other', { code });
}
