// Lo que pasa ahora mismo, en la portada (como en Hotel): gente en la web, partidas locales y
// partidas online en curso. Solo cifras del momento (/api/live); si no hay nada, no se dice nada.

import { useEffect, useState } from 'react';
import { phrase } from '../i18n/langs';
import { useLang } from './i18n';
import { presenceId } from './presence';

const POLL_MS = 5000;

/** Lo que pasa ahora mismo (/api/live). Una sola consulta periódica para todos los que lo enseñan. */
type Live = { games: number; players: number; local?: number; others?: number };
let live: Live | null = null;
const liveSubs = new Set<(l: Live | null) => void>();
/** Hay una ronda de consultas en marcha (como mucho una a la vez). */
let polling = false;
async function pollLive() {
  try {
    const r = await fetch(`/api/live?s=${presenceId()}`, { cache: 'no-store' });
    // (Un servidor viejo sin /api/live: no se dice nada.)
    if (r.ok) { live = await r.json().catch(() => null); liveSubs.forEach((f) => f(live)); }
  } catch { /* sin conexión: se reintenta */ }
  if (liveSubs.size) setTimeout(pollLive, document.hidden ? POLL_MS * 3 : POLL_MS);
  else polling = false;
}
function useLiveNow() {
  const [l, setL] = useState(live);
  useEffect(() => {
    liveSubs.add(setL);
    if (!polling) { polling = true; void pollLive(); }
    return () => { liveSubs.delete(setL); };
  }, []);
  return l;
}

/** «Ahora mismo» con un punto verde; si no hay nada que decir, nada (un «0» echa para atrás). */
function LiveLine({ parts, className = '' }: { parts: (string | false)[]; className?: string }) {
  const text = parts.filter(Boolean).join(' · ');
  return text ? <p className={`live-now ${className}`}><span className="live-dot" aria-hidden />{text}</p> : null;
}

function useTr() {
  const { lang } = useLang();
  return (es: string, en: string, p?: Record<string, string | number>) => phrase(lang, es, en, p);
}

/** Gente con la web abierta ahora mismo aparte de quien mira, para lo alto de la portada. */
export function WebNow() {
  const tr = useTr();
  const n = useLiveNow()?.others ?? 0;
  return <LiveLine className="web-now" parts={[n > 0 && (n === 1 ? tr('1 persona más en la web ahora', '1 other person on the site now') : tr('{n} personas más en la web ahora', '{n} other people on the site now', { n }))]} />;
}

/** Partidas locales que se están jugando ahora mismo, para el panel de partida local. */
export function LocalNow() {
  const tr = useTr();
  const n = useLiveNow()?.local ?? 0;
  return <LiveLine parts={[n > 0 && (n === 1 ? tr('1 partida local', '1 local game') : tr('{n} partidas locales', '{n} local games', { n }))]} />;
}

/** Ahora mismo, online: partidas en curso y jugadores conectados, para el panel online. */
export function OnlineNow() {
  const tr = useTr();
  const l = useLiveNow();
  if (!l) return null;
  return (
    <LiveLine parts={[
      l.games > 0 && (l.games === 1 ? tr('1 partida en curso', '1 game in progress') : tr('{n} partidas en curso', '{n} games in progress', { n: l.games })),
      l.players > 0 && (l.players === 1 ? tr('1 jugador conectado', '1 player online') : tr('{n} jugadores conectados', '{n} players online', { n: l.players })),
    ]} />
  );
}
