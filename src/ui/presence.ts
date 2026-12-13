// Avisos al contador de uso anónimo del servidor (server/stats.ts), como en Hotel: que la web se
// ha abierto, que sigue abierta (cada minuto, mientras se ve) y en qué pantalla está, cuándo
// empieza una partida local y cuándo se cierra. Solo un identificador al azar por pestaña; nada
// del jugador. Con él, la portada dice cuánta gente hay ahora mismo.
// (En desarrollo no avisa: las pruebas no cuentan.)

export type PresenceMode = 'menu' | 'local' | 'online';

let mode: PresenceMode = 'menu';
let started = false;

const sid = (() => {
  const fresh = () => Math.random().toString(36).slice(2, 12) + Date.now().toString(36);
  try {
    let s = sessionStorage.getItem('solares.sid');
    if (!s || !/^[a-z0-9]{8,40}$/.test(s)) { s = fresh(); sessionStorage.setItem('solares.sid', s); }
    return s;
  } catch {
    return fresh();
  }
})();

/** El identificador de esta pestaña (para que el servidor no la cuente entre «los demás»). */
export const presenceId = () => sid;

function send(e: 'load' | 'ping' | 'local' | 'bye') {
  if (import.meta.env.DEV) return;
  void fetch(`/api/hi?e=${e}&s=${sid}&m=${mode}`, { cache: 'no-store', keepalive: true }).catch(() => {});
}

/** Al abrir la web: el primer aviso y, mientras se vea, uno cada minuto. */
export function startPresence() {
  if (started) return;
  started = true;
  send('load');
  setInterval(() => { if (!document.hidden) send('ping'); }, 60_000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) send('ping'); });
  // Al cerrar o recargar la pestaña: que deje de contar ya (si no, tardaría un par de minutos).
  // (Y si vuelve de la caché del navegador con «atrás», que vuelva a contar.)
  window.addEventListener('pagehide', () => send('bye'));
  window.addEventListener('pageshow', (e) => { if (e.persisted) send('ping'); });
}

/** En qué pantalla está (portada, partida local u online). */
export function setPresenceMode(m: PresenceMode) {
  if (m === mode) return;
  mode = m;
  send('ping');
}

/** Empieza una partida local nueva. */
export const countLocalGame = () => send('local');
