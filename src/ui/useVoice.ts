// Chat de voz de la sala online (como en Hotel). No se pide el micrófono hasta que uno entra a
// propósito (botón del micrófono): un aviso de permisos nada más llegar echaba para atrás.

import { useCallback, useEffect, useRef, useState } from 'react';
import { VoiceMesh, type VoiceSnapshot } from '../net/voice';
import { duckMusic } from './music';
import type { useOnline } from './net';

const EMPTY: VoiceSnapshot = { mic: 'off', muted: false, speaking: {}, peerMuted: {}, connected: {} };

export interface VoiceUi {
  snap: VoiceSnapshot;
  /** Jugadores (asientos) que están en el chat de voz (hablando o solo escuchando). */
  inVoice: number[];
  /** De ellos, los que solo escuchan (sin micrófono). */
  listeners: number[];
  toggleMute: () => void;
  /** Bandas de la voz de un jugador (0..1), para animar sus ondas. */
  bands: (id: number, n: number) => number[];
  togglePeer: (id: number) => void;
  /** Entrar en el chat de voz (pide el micrófono); también sirve para reintentar. */
  join: () => void;
  /** Entrar solo a escuchar, sin micrófono (no pide ningún permiso). */
  listen: () => void;
  /** Salir del chat de voz (sin salir de la sala). */
  leave: () => void;
}

/** En esta pestaña ya se entró al chat de voz de esta sala (y cómo): al recargar o reconectar
 *  se vuelve a entrar igual (el permiso ya está dado, no sale ningún aviso). */
const VOICE_ROOM_KEY = 'solares.voiceRoom';
type Mode = 'talk' | 'listen';
const joinedHere = (room: string): Mode | null => {
  try {
    const [r, m] = (sessionStorage.getItem(VOICE_ROOM_KEY) ?? '').split('|');
    return r === room ? (m === 'listen' ? 'listen' : 'talk') : null;
  } catch {
    return null;
  }
};
const remember = (room: string | null, mode?: Mode) => {
  try {
    if (room) sessionStorage.setItem(VOICE_ROOM_KEY, `${room}|${mode}`);
    else sessionStorage.removeItem(VOICE_ROOM_KEY);
  } catch {
    /* sin almacenamiento */
  }
};

export function useVoice(net: ReturnType<typeof useOnline>): VoiceUi | null {
  const [snap, setSnap] = useState<VoiceSnapshot>(EMPTY);
  const mesh = useRef<VoiceMesh | null>(null);
  const netRef = useRef(net);
  netRef.current = net;
  const room = net.online?.room.code;
  const you = net.online?.you ?? -1;
  const bands = useCallback((id: number, n: number) => mesh.current?.bands(id, n) ?? new Array<number>(n).fill(0), []);

  const join = useCallback(() => {
    const m = mesh.current, r = netRef.current.online?.room.code;
    if (!m || !r) return;
    remember(r, 'talk');
    void m.start().then((ok) => { if (ok) netRef.current.setVoice(true); });
  }, []);
  const listen = useCallback(() => {
    const m = mesh.current, r = netRef.current.online?.room.code;
    if (!m || !r) return;
    remember(r, 'listen');
    if (m.listen()) netRef.current.setVoice(true, true);
  }, []);
  const leave = useCallback(() => {
    remember(null);
    mesh.current?.off();
    netRef.current.setVoice(false);
  }, []);

  // Al entrar en una sala: preparar la voz (sin pedir el micrófono, salvo que ya se entrara).
  useEffect(() => {
    if (!room || you < 0) return;
    const m = new VoiceMesh(you, (to, data) => netRef.current.sendRtc(to, data), setSnap);
    mesh.current = m;
    netRef.current.onRtc((from, data) => { void m.handle(from, data); });
    const mode = joinedHere(room);
    if (mode === 'talk') void m.start().then((ok) => { if (ok) netRef.current.setVoice(true); });
    else if (mode === 'listen' && m.listen()) netRef.current.setVoice(true, true);
    return () => {
      netRef.current.onRtc(null);
      netRef.current.setVoice(false);
      m.stop();
      mesh.current = null;
      setSnap(EMPTY);
    };
  }, [room, you]);

  // Tras una reconexión, el servidor nos ha sacado del chat: volver a apuntarse en cuanto la
  // sala dice que no estamos.
  const listed = !!net.online?.room.seats[you]?.voice;
  useEffect(() => {
    if (net.connected && (snap.mic === 'on' || snap.mic === 'listen') && net.online && !listed) net.setVoice(true, snap.mic === 'listen');
  }, [net.connected, snap.mic, listed, !!net.online]); // eslint-disable-line react-hooks/exhaustive-deps

  const seats = net.online?.room.seats ?? [];
  const inVoice = seats.map((s, i) => (s.voice && s.online ? i : -1)).filter((i) => i >= 0);
  const listeners = inVoice.filter((i) => seats[i]?.listen);
  const key = `${inVoice.join(',')}/${listeners.join(',')}`;
  useEffect(() => { mesh.current?.sync(inVoice, listeners); }, [key, snap.mic]); // eslint-disable-line react-hooks/exhaustive-deps

  // La música baja mientras habla otro jugador.
  const othersTalking = Object.entries(snap.speaking).some(([id, v]) => v && Number(id) !== you);
  useEffect(() => duckMusic(othersTalking), [othersTalking]);
  useEffect(() => () => duckMusic(false), []);

  if (!room) return null;
  return {
    snap,
    inVoice,
    listeners,
    bands,
    toggleMute: () => mesh.current?.setMuted(!snap.muted),
    togglePeer: (id) => mesh.current?.setPeerMuted(id, !snap.peerMuted[id]),
    join,
    listen,
    leave,
  };
}
