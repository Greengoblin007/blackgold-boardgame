// Conexión con el servidor de salas. El servidor tiene el estado; aquí solo se recibe.

import { useCallback, useEffect, useRef, useState } from 'react';
import type { Action, GameState } from '../engine/engine';
import { setIceServers } from '../net/voice';
import { WS_PATH, type ChatMsg, type ClientMsg, type RoomInfo, type RtcSignal, type ServerMsg } from '../net/protocol';

const store = {
  get: (k: string) => {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set: (k: string, v: string | null) => {
    try {
      if (v === null) localStorage.removeItem(k);
      else localStorage.setItem(k, v);
    } catch {
      /* sin almacenamiento */
    }
  },
};

/**
 * Tu identificador en cada sala (para volver a tu asiento al recargar): uno distinto por sala,
 * así quien llegara a saber uno no podría ocupar tu asiento en las demás.
 */
const TOKENS_KEY = 'solares.tokens';
const TOKENS_KEEP = 20;
function tokens(): Record<string, string> {
  try {
    const v = JSON.parse(store.get(TOKENS_KEY) ?? '{}');
    return v && typeof v === 'object' ? v : {};
  } catch {
    return {};
  }
}
function saveToken(room: string, t: string) {
  const all = Object.entries({ ...tokens(), [room]: t }).filter(([k]) => k !== room).concat([[room, t]]);
  store.set(TOKENS_KEY, JSON.stringify(Object.fromEntries(all.slice(-TOKENS_KEEP))));
}
export function token(room: string): string {
  const known = tokens()[room];
  if (known) return known;
  // (El de antes, uno para todas las salas: sirve aún para la sala en la que estabas.)
  const legacy = store.get('solares.token');
  const t = legacy && store.get('solares.room') === room ? legacy : crypto.randomUUID();
  saveToken(room, t);
  return t;
}

export const savedName = () => store.get('solares.name') ?? '';
export const saveName = (n: string) => store.set('solares.name', n);

export interface Reaction {
  id: number;
  from: number;
  emoji: string;
}

export interface Online {
  room: RoomInfo;
  you: number;
  state: GameState | null;
}

export function useOnline(onError: (code: string) => void) {
  const [online, setOnline] = useState<Online | null>(null);
  const ws = useRef<WebSocket | null>(null);
  /** Sala a la que volver si se corta la conexión. */
  const rejoin = useRef<{ room: string; name: string } | null>(null);
  const errRef = useRef(onError);
  errRef.current = onError;
  /** Chat de la sala (lo que manda el servidor: el historial al entrar y luego cada mensaje). */
  const [chat, setChat] = useState<ChatMsg[]>([]);
  /** Hay conexión con el servidor (si no, se está reconectando). */
  const [connected, setConnected] = useState(false);
  /** Reacciones recibidas (las últimas): las dibuja ReactionLayer. */
  const [reactions, setReactions] = useState<Reaction[]>([]);
  const reactionId = useRef(0);
  /** Nombres silenciados en este navegador: no se ven sus mensajes ni sus reacciones. */
  const [muted, setMuted] = useState<string[]>([]);
  /** Quien atiende la señalización del chat de voz (useVoice). */
  const rtcHandler = useRef<((from: number, data: RtcSignal) => void) | null>(null);
  /** El identificador de la sala que se está creando (se guarda cuando llega su código). */
  const creating = useRef<string | null>(null);

  const open = useCallback((first: ClientMsg) => {
    ws.current?.close();
    const sock = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}${WS_PATH}`);
    ws.current = sock;
    sock.onopen = () => {
      setConnected(true);
      sock.send(JSON.stringify(first));
    };
    sock.onmessage = (ev) => {
      const m: ServerMsg = JSON.parse(ev.data);
      if (m.t === 'room') {
        if (creating.current) { saveToken(m.room.code, creating.current); creating.current = null; }
        setOnline({ room: m.room, you: m.you, state: m.state });
        rejoin.current = { room: m.room.code, name: m.room.seats[m.you].name };
        store.set('solares.room', m.room.code);
      } else if (m.t === 'error') {
        // (La sala ya no existe, p. ej. caducó mientras no estabas: de vuelta al menú.)
        if (m.error === 'noRoom') reset();
        errRef.current(m.error);
      } else if (m.t === 'left') reset();
      else if (m.t === 'replaced') {
        // Otra pestaña con tu asiento: esta lo deja (sin borrar la sala guardada, que es de la otra).
        rejoin.current = null;
        setOnline(null);
        errRef.current('replaced');
      } else if (m.t === 'ice') setIceServers(m.servers);
      else if (m.t === 'chatHistory') setChat(m.messages);
      else if (m.t === 'chat') setChat((c) => [...c.slice(-199), m.msg]);
      else if (m.t === 'rtc') rtcHandler.current?.(m.from, m.data);
      else if (m.t === 'react') {
        const id = ++reactionId.current;
        setReactions((r) => [...r.slice(-11), { id, from: m.from, emoji: m.emoji }]);
      }
    };
    sock.onclose = () => {
      if (ws.current !== sock) return;
      ws.current = null;
      setConnected(false);
      if (rejoin.current) setTimeout(() => { const r = rejoin.current; if (r && ws.current === null) open({ t: 'join', room: r.room, name: r.name, token: token(r.room) }); }, 1500);
    };
  }, []);

  /** Fuera de la sala: se olvida (y no se intenta volver). */
  const reset = useCallback(() => {
    rejoin.current = null;
    store.set('solares.room', null);
    setOnline(null);
    setChat([]);
    setReactions([]);
  }, []);

  // Al abrir la página: vuelve a la sala en la que estabas (o a la del enlace ?sala=XXXX).
  useEffect(() => {
    const code = store.get('solares.room');
    if (code && savedName()) open({ t: 'join', room: code, name: savedName(), token: token(code) });
  }, [open]);

  const send = useCallback((m: ClientMsg) => {
    if (ws.current?.readyState === WebSocket.OPEN) ws.current.send(JSON.stringify(m));
    else errRef.current('offline');
  }, []);

  return {
    online,
    create: (name: string) => open({ t: 'create', name, token: (creating.current = crypto.randomUUID()) }),
    join: (room: string, name: string) => open({ t: 'join', room: room.toUpperCase(), name, token: token(room.toUpperCase()) }),
    send,
    act: (action: Action) => send({ t: 'action', action }),
    chat,
    connected,
    sendChat: (text: string) => send({ t: 'chat', text }),
    reactions,
    react: (emoji: string) => send({ t: 'react', emoji }),
    muted,
    toggleMute: (name: string) => setMuted((x) => (x.includes(name) ? x.filter((n) => n !== name) : [...x, name])),
    setVoice: (on: boolean, listen?: boolean) => ws.current?.readyState === WebSocket.OPEN && ws.current.send(JSON.stringify({ t: 'voice', on, listen })),
    sendRtc: (to: number, data: RtcSignal) => ws.current?.readyState === WebSocket.OPEN && ws.current.send(JSON.stringify({ t: 'rtc', to, data })),
    onRtc: (f: ((from: number, data: RtcSignal) => void) | null) => { rtcHandler.current = f; },
    leave: () => {
      // Sin conexión no llegaría la respuesta: se sale igualmente (el servidor ya la verá cerrada).
      if (ws.current?.readyState === WebSocket.OPEN) ws.current.send(JSON.stringify({ t: 'leave' }));
      else { ws.current?.close(); ws.current = null; reset(); }
      rejoin.current = null;
      store.set('solares.room', null);
    },
  };
}
