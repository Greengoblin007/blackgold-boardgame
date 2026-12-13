import type { AiLevel } from '../engine/ai';
import type { Lang } from '../i18n/langs';
import type { Action, GameState, Rules } from '../engine/engine';

export const WS_PATH = '/ws';

export type ClientMsg =
  | { t: 'create'; name: string; token: string }
  | { t: 'join'; room: string; name: string; token: string }
  /** El anfitrión cambia el tablero o las reglas (antes de empezar). */
  | { t: 'lobby'; board?: string }
  /** El anfitrión añade o quita un jugador IA (antes de empezar). */
  | { t: 'addBot' }
  | { t: 'removeBot'; seat: number }
  | { t: 'botLevel'; seat: number; level: AiLevel }
  /** Elige un color libre para su ficha; el anfitrión, también el de una IA (`seat`). */
  | { t: 'color'; color: number; seat?: number }
  | { t: 'start' }
  | { t: 'action'; action: Action }
  /** Volver a la sala de espera al terminar (anfitrión). */
  | { t: 'rematch' }
  /** Mensaje del chat de la sala. */
  | { t: 'chat'; text: string }
  /** Reacción rápida (emoji que sale flotando de la ficha del jugador). */
  | { t: 'react'; emoji: string }
  /** Entra o sale del chat de voz (`listen`: sin micrófono, solo a escuchar). */
  | { t: 'voice'; on: boolean; listen?: boolean }
  /** Señalización WebRTC para otro jugador de la sala (el servidor solo la reenvía). */
  | { t: 'rtc'; to: number; data: RtcSignal }
  /** «He vuelto»: quien la IA estaba sustituyendo por no jugar recupera su asiento. */
  | { t: 'back' }
  | { t: 'leave' };

/** Mensaje del chat (solo vive en la memoria del servidor mientras dura la sala). */
export interface ChatMsg {
  /** Asiento que lo escribe; -1 = aviso del sistema. */
  from: number;
  /** Nombre de quien lo escribe (los asientos se renumeran si alguien se va de la sala de espera). */
  name?: string;
  text: string;
  /** Mensajes de las IA: en los dos idiomas (cada uno lo lee en el suyo). */
  tr?: ChatText;
  at: number;
}

/** Un mensaje en todos los idiomas (cada uno lo lee en el suyo). */
export type ChatText = Record<Lang, string>;

/** Emojis de reacción permitidos. */
export const REACTIONS = ['😂', '😱', '👏', '💸', '😡', '🎉'];

export const CHAT_MAX_LEN = 200;

/** Oferta/respuesta SDP o candidato ICE entre dos navegadores. */
export interface RtcSignal {
  sdp?: RTCSessionDescriptionInit;
  candidate?: RTCIceCandidateInit;
}

export interface SeatInfo {
  name: string;
  color: number;
  online: boolean;
  /** Está en el chat de voz (`listen`: solo escuchando, sin micrófono). */
  voice: boolean;
  listen?: boolean;
  /** Las IA: su nivel; las personas, null. */
  level: AiLevel | null;
  /** Persona a la que la IA sustituye (desconectada o sin jugar) hasta que vuelva, como en Hotel. */
  away?: boolean;
}

/** Lo que se espera a un jugador desconectado antes de que la IA juegue por él. */
export const AWAY_MS = 45_000;
/** Plazo de cada jugada: si no mueves, la IA mueve por ti… */
export const TURN_MS = 90_000;
/** …y tras tantas seguidas, se queda tu asiento hasta que vuelvas. */
export const TURN_STRIKES = 3;

export interface RoomInfo {
  code: string;
  seats: SeatInfo[];
  board: string;
  rules: Rules;
  started: boolean;
  /** Asiento del anfitrión (la primera persona conectada). */
  host: number;
}

/** Sala de espera abierta (la lista de la portada, en /api/rooms). */
export interface OpenRoom {
  room: string;
  host: string;
  board: string;
  players: number;
}

export type ServerMsg =
  /** `you`: tu asiento. */
  | { t: 'room'; room: RoomInfo; you: number; state: GameState | null }
  | { t: 'chat'; msg: ChatMsg }
  | { t: 'chatHistory'; messages: ChatMsg[] }
  | { t: 'rtc'; from: number; data: RtcSignal }
  | { t: 'react'; from: number; emoji: string }
  /** Servidores TURN para el chat de voz (credenciales de un día). */
  | { t: 'ice'; servers: RTCIceServerInfo[] }
  | { t: 'error'; error: string }
  | { t: 'left' }
  /** Has abierto la sala en otra pestaña (o en otro dispositivo): esta se queda fuera. */
  | { t: 'replaced' };

/** Como RTCIceServer (que no existe en Node). */
export interface RTCIceServerInfo { urls: string | string[]; username?: string; credential?: string }
