// Contador de uso anónimo (como en Hotel): cuánta gente abre la web, cuántas partidas se empiezan
// y cuántos hay en este momento. Solo cifras (ni IPs, ni nombres, ni navegadores) y un
// identificador al azar por pestaña, que solo sirve para no contar dos veces a la misma visita en
// el día. Se guarda en data/stats.json y no se enseña en ninguna parte: lo lee el dueño del servidor.

import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

export const STATS_MODES = ['menu', 'local', 'online'] as const;
export type StatsMode = (typeof STATS_MODES)[number];
export const STATS_EVENTS = ['load', 'ping', 'local', 'bye'] as const;
export type StatsEvent = (typeof STATS_EVENTS)[number];

/** Una pestaña cuenta como «ahora» si ha avisado en este tiempo (avisa cada minuto). */
const NOW_MS = 150_000;
/** Pestañas a la vez y visitas al día que se cuentan como mucho. */
const MAX_LIVE = 5000;
const MAX_SEEN = 100_000;

interface Day {
  /** Veces que se abre la web. */
  loads: number;
  /** Visitas distintas (pestañas). */
  visitors: number;
  localGames: number;
  onlineGames: number;
  /** Lo máximo que ha habido a la vez. */
  peak: number;
  /** Aperturas de la web por hora (0-23, hora del servidor). */
  hours: number[];
}
interface Stats {
  days: Record<string, Day>;
  /** Cuántos hay en este momento (se actualiza cada minuto). */
  now: { at: string; total: number } & Record<StatsMode, number>;
}

const day = (d = new Date()) => d.toLocaleDateString('sv-SE'); // AAAA-MM-DD, hora local
const emptyDay = (): Day => ({ loads: 0, visitors: 0, localGames: 0, onlineGames: 0, peak: 0, hours: Array(24).fill(0) });

export function createStats(file: string) {
  let stats: Stats = { days: {}, now: { at: '', total: 0, menu: 0, local: 0, online: 0 } };
  try { stats = { ...stats, ...JSON.parse(readFileSync(file, 'utf8')) }; } catch { /* aún no hay */ }
  /** Pestañas abiertas: cuándo avisaron por última vez y en qué pantalla están. */
  const live = new Map<string, { at: number; mode: StatsMode }>();
  /** Las visitas de hoy ya contadas (solo en memoria). */
  let seen = { day: day(), ids: new Set<string>() };

  const today = () => {
    const d = day();
    if (seen.day !== d) seen = { day: d, ids: new Set() };
    return (stats.days[d] ??= emptyDay());
  };

  let saveTimer: ReturnType<typeof setTimeout> | null = null;
  const save = () => {
    if (saveTimer) return;
    saveTimer = setTimeout(() => {
      saveTimer = null;
      try {
        mkdirSync(dirname(file), { recursive: true });
        writeFileSync(`${file}.tmp`, JSON.stringify(stats), { mode: 0o600 });
        renameSync(`${file}.tmp`, file);
      } catch (e) {
        console.error('No se pudo guardar el contador de uso:', e);
      }
    }, 5000);
  };

  /** Cuenta los que hay ahora (y el máximo del día). */
  const tick = () => {
    const cut = Date.now() - NOW_MS;
    const now = { at: new Date().toISOString(), total: 0, menu: 0, local: 0, online: 0 };
    for (const [id, p] of live) {
      if (p.at < cut) { live.delete(id); continue; }
      now.total++;
      now[p.mode]++;
    }
    stats.now = now;
    const d = today();
    d.peak = Math.max(d.peak, now.total);
    save();
  };
  setInterval(tick, 60_000).unref();

  return {
    /** Un aviso de la web: se abre, sigue abierta (cada minuto), empieza una partida local o se cierra. */
    hit(event: StatsEvent, id: string, mode: StatsMode) {
      // Se cierra la pestaña: deja de contar ya, sin esperar a que pasen los minutos.
      if (event === 'bye') { if (live.delete(id)) tick(); return; }
      // (Un tope, por si alguien manda identificadores inventados a montones.)
      if (!live.has(id) && (live.size >= MAX_LIVE || seen.ids.size >= MAX_SEEN)) return;
      const d = today();
      live.set(id, { at: Date.now(), mode });
      if (!seen.ids.has(id)) { seen.ids.add(id); d.visitors++; }
      if (event === 'load') { d.loads++; d.hours[new Date().getHours()]++; }
      if (event === 'local') d.localGames++;
      tick();
    },
    /** Pestañas con una partida local a la vista ahora mismo (para la portada). */
    localNow() {
      const cut = Date.now() - NOW_MS;
      let n = 0;
      for (const p of live.values()) if (p.mode === 'local' && p.at >= cut) n++;
      return n;
    },
    /** Pestañas con la web a la vista ahora mismo, en cualquier pantalla, sin contar la de quien
     *  pregunta (para la portada: «N personas más en la web»). */
    othersNow(self: string) {
      const cut = Date.now() - NOW_MS;
      let n = 0;
      for (const [id, p] of live) if (id !== self && p.at >= cut) n++;
      return n;
    },
    /** Empieza una partida online (o su revancha). */
    onlineGame() { today().onlineGames++; save(); },
  };
}
