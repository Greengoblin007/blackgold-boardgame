// Servidor online: salas con código, estado autoritativo y difusión por WebSocket.
// También sirve la app compilada (dist/), así que basta con abrir http://host:3000.
//   npm run build && npm run server
//
// Los clientes solo mandan acciones; el servidor las pasa por el motor y reparte el estado.
// Las salas se guardan en data/rooms.json (como en Hotel): un reinicio no corta las partidas.

import { randomInt, randomUUID } from 'node:crypto';
import { createReadStream, existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingMessage } from 'node:http';
import { dirname, extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocket, WebSocketServer } from 'ws';
import { DEFAULT_BOARD, isBoardId } from '../src/boards';
import { decide, isAiLevel, pendingActor, type AiLevel } from '../src/engine/ai';
import { comment, reactEmoji, reply } from './bot';
import { STATS_EVENTS, STATS_MODES, createStats, type StatsEvent, type StatsMode } from './stats';
import { animationMs } from '../src/engine/anim';
import { ghostMs } from '../src/engine/ghostPlan';
import { botName } from '../src/engine/botNames';
import { DEFAULT_RULES, MAX_PLAYERS, MIN_PLAYERS, NAME_MAX, PLAYER_COLORS, apply, newGame, type Action, type GameState, type Rules } from '../src/engine/engine';
import { allLangs } from '../src/i18n/langs';
import { AWAY_MS, CHAT_MAX_LEN, REACTIONS, TURN_MS, TURN_STRIKES, WS_PATH, type ChatMsg, type ChatText, type ClientMsg, type OpenRoom, type RoomInfo, type RTCIceServerInfo, type ServerMsg } from '../src/net/protocol';

const PORT = Number(process.env.PORT ?? 3000);
const DIST = fileURLToPath(new URL('../dist/', import.meta.url));
const MAX_MSG_BYTES = 32 * 1024;
/** Sala sin nadie conectado: se borra pasado este tiempo. */
const EMPTY_ROOM_MS = 30 * 60_000;
/** Mensajes de chat: uno cada tanto como mucho, y los últimos que se guardan. */
const CHAT_GAP_MS = 400;
const CHAT_KEEP = 200;
const CONTROL_CHARS = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e]/g;
/** Límites contra abusos (como en Hotel): salas en total, por IP y por hora, y ritmo de mensajes. */
const MAX_ROOMS = 300;
const ROOMS_PER_IP_PER_HOUR = 20;
const LOBBIES_PER_IP = 3;
const MSG_BURST = 40;
const MSG_PER_SEC = 15;

interface Seat {
  name: string;
  token: string;
  color: number;
  socket: WebSocket | null;
  /** Solo las IA: su nivel. */
  level?: AiLevel;
  /** En el chat de voz (`listen`: solo escuchando). */
  voice?: boolean;
  listen?: boolean;
  chattedAt?: number;
  reactedAt?: number;
  /** Persona a la que sustituye la IA (desconectada o sin jugar) hasta que vuelva. */
  away?: boolean;
  awayTimer?: ReturnType<typeof setTimeout> | null;
  /** Jugadas seguidas que ha tenido que hacer la IA por él (por no mover a tiempo). */
  strikes?: number;
}

interface Room {
  code: string;
  /** Desde dónde se creó (para el límite de salas por IP; no se guarda). */
  ip?: string;
  seats: Seat[];
  board: string;
  rules: Rules;
  state: GameState | null;
  emptySince: number | null;
  botTimer?: ReturnType<typeof setTimeout>;
  /** El estado para el que está pensando la IA (si llega otro igual, no vuelve a empezar). */
  botState?: GameState | null;
  /** Plazo de la jugada en curso (y el estado al que corresponde). */
  turnTimer?: ReturnType<typeof setTimeout> | null;
  turnState?: GameState | null;
  /** Chat de la sala: solo en memoria, nunca se guarda; se borra con la sala. */
  chat: ChatMsg[];
}

const rooms = new Map<string, Room>();

// --- Salas guardadas en disco ------------------------------------------------
// Así un reinicio del servidor no corta las partidas: al volver, cada jugador recupera su
// asiento con su identificador. El chat NO se guarda (es temporal).

const DATA_DIR = fileURLToPath(new URL('../data/', import.meta.url));
const ROOMS_FILE = resolve(DATA_DIR, process.env.SOLARES_ROOMS_FILE ?? 'rooms.json');
let saveTimer: ReturnType<typeof setTimeout> | null = null;

interface SavedSeat { name: string; token: string; color: number; level?: AiLevel; away?: boolean; strikes?: number }
interface SavedRoom { code: string; board: string; rules: Rules; state: GameState | null; seats: SavedSeat[] }

function saveRoomsNow() {
  if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
  const data: SavedRoom[] = [...rooms.values()].map((r) => ({
    code: r.code, board: r.board, rules: r.rules, state: r.state && { ...r.state, fx: [] },
    seats: r.seats.map((s) => ({ name: s.name, token: s.token, color: s.color, level: s.level, away: s.away || undefined, strikes: s.strikes || undefined })),
  }));
  try {
    mkdirSync(dirname(ROOMS_FILE), { recursive: true });
    // Solo legible por tu usuario: lleva los identificadores con los que cada jugador recupera su asiento.
    writeFileSync(`${ROOMS_FILE}.tmp`, JSON.stringify(data), { mode: 0o600 });
    renameSync(`${ROOMS_FILE}.tmp`, ROOMS_FILE); // escritura atómica: nunca queda a medias
  } catch (e) {
    console.error('No se pudieron guardar las salas:', e);
  }
}

/** Guarda poco después del último cambio (no en cada jugada). */
const saveRooms = () => { if (!saveTimer) saveTimer = setTimeout(saveRoomsNow, 1000); };

function loadRooms() {
  if (!existsSync(ROOMS_FILE)) return;
  try {
    const data = JSON.parse(readFileSync(ROOMS_FILE, 'utf8')) as SavedRoom[];
    for (const r of data) {
      if (!isBoardId(r.board)) continue;
      // (Nadie está conectado aún: la sala cuenta como vacía desde ahora.)
      rooms.set(r.code, {
        code: r.code, board: r.board, rules: { ...DEFAULT_RULES }, state: r.state, emptySince: Date.now(), chat: [],
        seats: r.seats.map((s) => ({ name: s.name, token: s.token, color: s.color, socket: null, level: s.level && isAiLevel(s.level) ? s.level : undefined, away: s.away, strikes: s.strikes })),
      });
    }
    // Tras el reinicio nadie está conectado: los que no vuelvan a tiempo, los cubre la IA.
    for (const r of rooms.values()) for (const s of r.seats) watchAway(r, s);
    console.log(`📂 ${rooms.size} sala(s) recuperada(s) del disco`);
  } catch (e) {
    console.error('No se pudieron leer las salas guardadas:', e);
  }
}

// Al cerrar el servidor (Ctrl-C), se guarda todo al momento.
for (const sig of ['SIGINT', 'SIGTERM'] as const) process.on(sig, () => { saveRoomsNow(); process.exit(0); });

const rng = () => randomInt(0, 2 ** 32) / 2 ** 32;

/** Contador de uso anónimo (data/stats.json): solo cifras, como en Hotel. */
const stats = createStats(join(DATA_DIR, process.env.SOLARES_STATS_FILE ?? 'stats.json'));
/** Partidas online «en curso» en la portada: con al menos dos personas (una sola contra la IA no cuenta). */
const MIN_HUMANS = 2;

// --- Servidores TURN para el chat de voz (como en Hotel) -------------------------
// Con solo STUN, la voz no conecta tras algunos routers o redes móviles: el TURN reenvía el
// audio. La clave de Cloudflare va en data/turn.json ({ "keyId": "…", "apiToken": "…" }) o en
// SOLARES_TURN_KEY_ID y SOLARES_TURN_API_TOKEN, y nunca sale del servidor: a cada jugador se le
// dan credenciales que caducan en un día. Sin clave, solo STUN.

const TURN_FILE = join(DATA_DIR, process.env.SOLARES_TURN_FILE ?? 'turn.json');
const TURN_ENV = process.env.SOLARES_TURN_KEY_ID && process.env.SOLARES_TURN_API_TOKEN
  ? { keyId: process.env.SOLARES_TURN_KEY_ID, apiToken: process.env.SOLARES_TURN_API_TOKEN }
  : null;
const ICE_TTL_S = 86_400;
let ice: { servers: RTCIceServerInfo[]; until: number } | null = null;
let iceAsk: Promise<RTCIceServerInfo[] | null> | null = null;

async function iceServers(): Promise<RTCIceServerInfo[] | null> {
  if (ice && Date.now() < ice.until) return ice.servers;
  if (!TURN_ENV && !existsSync(TURN_FILE)) return null;
  iceAsk ??= (async () => {
    try {
      const { keyId, apiToken } = TURN_ENV ?? (JSON.parse(readFileSync(TURN_FILE, 'utf8')) as { keyId: string; apiToken: string });
      const res = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(keyId)}/credentials/generate-ice-servers`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ ttl: ICE_TTL_S }),
        signal: AbortSignal.timeout(5000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const { iceServers: servers } = (await res.json()) as { iceServers: RTCIceServerInfo[] };
      // Se renuevan a mitad de su vida: quien las reciba aún tiene medio día de margen.
      ice = { servers, until: Date.now() + (ICE_TTL_S * 1000) / 2 };
      return servers;
    } catch (e) {
      console.error('No se pudieron pedir las credenciales TURN:', e);
      return null;
    } finally {
      iceAsk = null;
    }
  })();
  return iceAsk;
}

async function sendIce(ws: WebSocket) {
  const servers = await iceServers();
  if (servers) send(ws, { t: 'ice', servers });
}

function newCode(): string {
  const ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  let code: string;
  do code = Array.from({ length: 4 }, () => ABC[randomInt(ABC.length)]).join('');
  while (rooms.has(code));
  return code;
}

/**
 * Nombre limpio: sin caracteres de control ni invisibles (de ancho cero, los que dan la vuelta
 * al texto…) y con las letras «raras» normalizadas, para que nadie se haga pasar por otro.
 */
const cleanName = (v: unknown) =>
  typeof v === 'string' ? v.normalize('NFKC').replace(CONTROL_CHARS, '').replace(/\p{Cf}/gu, '').replace(/\s+/g, ' ').trim().slice(0, NAME_MAX) : '';
const freeColor = (r: Room) => PLAYER_COLORS.findIndex((_, i) => !r.seats.some((s) => s.color === i));

function info(r: Room): RoomInfo {
  return {
    code: r.code,
    seats: r.seats.map((s) => ({ name: s.name, color: s.color, online: s.socket !== null, voice: !!s.voice && s.socket !== null, listen: s.listen, level: s.level ?? null, away: s.away || undefined })),
    board: r.board,
    rules: r.rules,
    started: r.state !== null,
    host: hostOf(r),
  };
}

/**
 * El anfitrión: la primera persona conectada (si no hay, la primera persona). Así, si se va o
 * se le corta, otro puede empezar la partida o pedir la revancha.
 */
function hostOf(r: Room): number {
  const online = r.seats.findIndex((s) => !s.level && s.socket);
  return online >= 0 ? online : Math.max(0, r.seats.findIndex((s) => !s.level));
}
const isHost = (r: Room | null, seat: number): r is Room => !!r && seat === hostOf(r);

const send = (ws: WebSocket, m: ServerMsg) => ws.readyState === WebSocket.OPEN && ws.send(JSON.stringify(m));

function broadcast(r: Room) {
  const room = info(r);
  r.seats.forEach((s, you) => s.socket && send(s.socket, { t: 'room', room, you, state: r.state }));
  scheduleBot(r);
  watchTurn(r);
  saveRooms();
}

const humansOnline = (r: Room) => r.seats.some((s) => !s.level && s.socket?.readyState === WebSocket.OPEN);
/** Asiento que mueve la IA: los jugadores IA y las personas ausentes. */
const botPlays = (s: Seat | undefined) => !!s && (!!s.level || !!s.away);
/** Niveles con que juega la IA cada asiento (por una persona ausente, el normal). */
const levels = (r: Room) => r.seats.map((s) => s.level ?? (s.away ? 'normal' : null));
/** Aviso del sistema en el chat (llegadas, salidas…), en los dos idiomas. */
const notice = (r: Room, es: string, en: string, who: string) => postChat(r, -1, allLangs(es, en, { who }));

/** En plena partida, si quien se ha desconectado no vuelve en AWAY_MS, la IA juega por él. */
function watchAway(r: Room, s: Seat) {
  if (!r.state || r.state.phase.t === 'over' || s.awayTimer || s.level || s.away) return;
  s.awayTimer = setTimeout(() => {
    s.awayTimer = null;
    if (s.socket || !rooms.has(r.code) || !r.state || r.state.phase.t === 'over' || r.state.players[r.seats.indexOf(s)]?.out) return;
    s.away = true;
    notice(r, '🔌 {who} se ha desconectado: la IA juega en su lugar hasta que vuelva.', "🔌 {who} disconnected: the AI plays for them until they're back.", s.name);
    broadcast(r);
  }, Number(process.env.SOLARES_AWAY_MS ?? AWAY_MS));
}

/**
 * Plazo de cada jugada (como en Hotel): si a quien le toca (conectado) no mueve en TURN_MS, la
 * IA hace esa jugada por él; tras TURN_STRIKES seguidas, se queda su asiento hasta que vuelva
 * («back»). Si no, alguien con la pestaña abierta y sin jugar paraba la partida para siempre.
 */
function watchTurn(r: Room) {
  const G = r.state;
  if (r.turnTimer && r.turnState === G) return; // (la misma jugada: el plazo sigue)
  if (r.turnTimer) clearTimeout(r.turnTimer);
  r.turnTimer = null;
  if (!G || G.phase.t === 'over') return;
  const who = pendingActor(G);
  const s = who === null ? undefined : r.seats[who];
  if (who === null || !s || botPlays(s) || !s.socket) return; // (desconectado: watchAway)
  r.turnState = G;
  r.turnTimer = setTimeout(() => {
    r.turnTimer = null;
    if (r.state !== G || !rooms.has(r.code) || !s.socket || botPlays(s)) return;
    s.strikes = (s.strikes ?? 0) + 1;
    if (s.strikes >= TURN_STRIKES) {
      s.away = true;
      notice(r, '⏱️ {who} no responde: la IA juega en su lugar hasta que vuelva.', "⏱️ {who} isn't responding: the AI plays for them until they're back.", s.name);
      broadcast(r);
      return;
    }
    notice(r, '⏱️ {who} tardaba demasiado: la IA ha jugado su turno.', '⏱️ {who} took too long: the AI played for them.', s.name);
    play(r, who, decide(G, who, rng, levels(r)));
    // (El plazo empieza cuando se acaba de ver la jugada anterior.)
  }, Number(process.env.SOLARES_TURN_MS ?? TURN_MS) + ghostMs(G) + animationMs(G));
}

/**
 * Si le toca a una IA, juega cuando los demás han terminado de ver la jugada anterior (más
 * un rato «pensando»). Sin nadie conectado, las IA esperan.
 */
function scheduleBot(r: Room) {
  const G = r.state;
  // Lo mismo de antes (alguien entra, enciende el micro…): la IA sigue pensando, sin empezar
  // otra vez (si no, con mucho movimiento en la sala no llegaba a jugar nunca).
  if (r.botTimer && r.botState === G && G && humansOnline(r)) return;
  clearTimeout(r.botTimer);
  r.botTimer = undefined;
  r.botState = G;
  if (!G || !humansOnline(r)) return;
  const who = pendingActor(G);
  // Quien tiene que pagar o dar el cambio y no está conectado: lo hace el juego, para no parar la partida.
  if (who !== null && !r.seats[who]?.level && !r.seats[who]?.socket && (G.phase.t === 'pay' || G.phase.t === 'change' || G.phase.t === 'draw')) {
    const a: Action = G.phase.t === 'pay' ? { t: 'pay' } : G.phase.t === 'draw' ? { t: 'draw' } : { t: 'giveChange' };
    r.botTimer = setTimeout(() => { r.botTimer = undefined; if (r.state === G) play(r, who, a); }, 800);
    return;
  }
  if (who === null || !botPlays(r.seats[who])) return;
  r.botTimer = setTimeout(() => {
    r.botTimer = undefined;
    if (r.state !== G) return;
    const error = play(r, who, decide(G, who, rng, levels(r)));
    if (error) {
      console.error(`IA de ${r.code}: ${error}`);
      broadcast(r);
    }
  }, ghostMs(G) + animationMs(G) + 600 + randomInt(500));
}

/** Aplica una jugada (de quien sea), la reparte y deja que las IA la comenten (como en Hotel). */
function play(r: Room, seat: number, action: Action): string | null {
  const prev = r.state;
  if (!prev) return 'notStarted';
  const res = apply(prev, seat, action, rng);
  if (!res.ok) return res.error;
  r.state = res.state;
  broadcast(r);
  const next = res.state;
  // Cuando se ve la jugada: como mucho un comentario y una reacción con emoji, de una IA al azar.
  const anim = ghostMs(next) + animationMs(next);
  const bots = () => r.seats.map((s, i) => (s.level ? i : -1)).filter((i) => i >= 0 && !prev.players[i]?.out).sort(() => Math.random() - 0.5);
  for (const b of bots()) {
    const line = comment(prev, next, seat, action, b);
    if (line) { later(r, b, anim + 600 + randomInt(1200), (i) => postChat(r, i, line)); break; }
  }
  for (const b of bots()) {
    const e = reactEmoji(prev, next, seat, b);
    if (e) { later(r, b, anim + 300 + randomInt(700), (i) => sendReaction(r, i, e)); break; }
  }
  return null;
}

/** Lo que dirá una IA dentro de un rato, con su asiento de entonces (los de la sala de espera se renumeran). */
function later(r: Room, seat: number, ms: number, f: (seat: number) => void) {
  const s = r.seats[seat];
  setTimeout(() => {
    const i = r.seats.indexOf(s);
    if (rooms.has(r.code) && i >= 0) f(i);
  }, ms);
}

/**
 * Abandona la partida en marcha (como en Hotel): su asiento pasa a ser de la IA, con su dinero y
 * sus propiedades, y la partida sigue igual para los demás. Ya no puede volver a ese asiento.
 */
function handOver(r: Room, seat: number) {
  const s = r.seats[seat];
  if (s.awayTimer) { clearTimeout(s.awayTimer); s.awayTimer = null; }
  Object.assign(s, { level: 'normal', away: false, strikes: 0, voice: false, socket: null, token: `bot:${randomUUID()}` });
  notice(r, '🏳️ {who} abandona la partida: la IA sigue con su dinero y sus propiedades.', '🏳️ {who} leaves the game: the AI carries on with their money and properties.', s.name);
}

/** Vuelve quien la IA estaba sustituyendo: juega él otra vez (si la IA iba a mover por él, ya no). */
function comeBack(r: Room, s: Seat) {
  s.away = false;
  s.strikes = 0;
  notice(r, '👋 {who} ha vuelto.', '👋 {who} is back.', s.name);
  if (r.botTimer && r.state && pendingActor(r.state) === r.seats.indexOf(s)) { clearTimeout(r.botTimer); r.botTimer = undefined; }
}

function postChat(r: Room, from: number, text: ChatText) {
  const msg: ChatMsg = { from, name: r.seats[from]?.name, text: text.es, tr: text, at: Date.now() };
  r.chat.push(msg);
  if (r.chat.length > CHAT_KEEP) r.chat.splice(0, r.chat.length - CHAT_KEEP);
  for (const s of r.seats) if (s.socket) send(s.socket, { t: 'chat', msg });
}

function sendReaction(r: Room, from: number, emoji: string) {
  for (const s of r.seats) if (s.socket) send(s.socket, { t: 'react', from, emoji });
}

type Ctx = { room: Room | null; seat: number; ip: string };
/** Salas creadas desde cada IP en la última hora. */
const roomsByIp = new Map<string, number[]>();

function onMessage(ws: WebSocket, ctx: Ctx, m: ClientMsg) {
  const err = (error: string) => send(ws, { t: 'error', error });
  // Una conexión solo ocupa un asiento: si crea o entra en otra sala, deja la anterior (si no,
  // la sala vieja seguía «con alguien conectado» para siempre).
  if ((m.t === 'create' || m.t === 'join') && ctx.room) { detach(ctx.room, ws); Object.assign(ctx, { room: null, seat: -1 }); }
  const r = ctx.room;
  switch (m.t) {
    case 'create': {
      const name = cleanName(m.name);
      if (!name || typeof m.token !== 'string' || m.token.length > 64) return err('badName');
      if (rooms.size >= MAX_ROOMS) return err('serverFull');
      const recent = (roomsByIp.get(ctx.ip) ?? []).filter((t) => Date.now() - t < 3600_000);
      if (recent.length >= ROOMS_PER_IP_PER_HOUR) return err('tooManyRooms');
      // (Solo las salas de espera con alguien dentro: las abandonadas caducan solas.)
      if ([...rooms.values()].filter((x) => !x.state && x.ip === ctx.ip && humansOnline(x)).length >= LOBBIES_PER_IP) return err('tooManyRooms');
      roomsByIp.set(ctx.ip, [...recent, Date.now()]);
      const room: Room = { code: newCode(), ip: ctx.ip, seats: [], board: DEFAULT_BOARD, rules: { ...DEFAULT_RULES }, state: null, emptySince: null, chat: [] };
      room.seats.push({ name, token: m.token, color: 0, socket: ws });
      rooms.set(room.code, room);
      Object.assign(ctx, { room, seat: 0 });
      void sendIce(ws);
      return broadcast(room);
    }
    case 'join': {
      const room = rooms.get(String(m.room ?? '').toUpperCase());
      if (!room) return err('noRoom');
      const back = room.seats.findIndex((s) => s.token === m.token);
      if (back >= 0) {
        // Vuelve alguien que ya estaba (recarga, otra pestaña): se queda con su asiento.
        const s = room.seats[back];
        // (La otra pestaña se entera y no intenta volver: si no, se echaban una a otra sin fin.)
        if (s.socket && s.socket !== ws) { send(s.socket, { t: 'replaced' }); s.socket.close(); }
        s.socket = ws;
        Object.assign(ctx, { room, seat: back });
        // Si la IA le sustituía por haberse desconectado, recupera su sitio (y su turno). Si
        // era por no jugar, sigue la IA hasta que pulse «He vuelto».
        if (s.awayTimer) { clearTimeout(s.awayTimer); s.awayTimer = null; }
        if (s.away && (s.strikes ?? 0) < TURN_STRIKES) comeBack(room, s);
      } else {
        const name = cleanName(m.name);
        if (!name) return err('badName');
        if (room.state) return err('started');
        if (room.seats.length >= MAX_PLAYERS) return err('full');
        if (room.seats.some((s) => s.name.toLowerCase() === name.toLowerCase())) return err('nameTaken');
        if (typeof m.token !== 'string' || m.token.length > 64) return err('badName');
        room.seats.push({ name, token: m.token, color: freeColor(room), socket: ws });
        Object.assign(ctx, { room, seat: room.seats.length - 1 });
      }
      room.emptySince = null;
      send(ws, { t: 'chatHistory', messages: room.chat });
      void sendIce(ws);
      return broadcast(room);
    }
    case 'lobby': {
      if (!isHost(r, ctx.seat) || r.state) return err('notHost');
      if (m.board !== undefined) {
        if (!isBoardId(m.board)) return err('badBoard');
        r.board = m.board;
      }
      return broadcast(r);
    }
    case 'addBot': {
      if (!isHost(r, ctx.seat) || r.state) return err('notHost');
      if (r.seats.length >= MAX_PLAYERS) return err('full');
      r.seats.push({ name: botName(r.seats.map((s) => s.name)), token: `bot:${randomInt(2 ** 40)}`, color: freeColor(r), socket: null, level: 'normal' });
      return broadcast(r);
    }
    case 'removeBot': {
      if (!isHost(r, ctx.seat) || r.state) return err('notHost');
      if (!r.seats[m.seat]?.level) return err('notBot');
      r.seats.splice(m.seat, 1);
      return broadcast(r);
    }
    case 'botLevel': {
      if (!isHost(r, ctx.seat) || r.state) return err('notHost');
      if (!r.seats[m.seat]?.level || !isAiLevel(m.level)) return err('notBot');
      r.seats[m.seat].level = m.level;
      return broadcast(r);
    }
    case 'color': {
      if (!r || r.state) return err('notNow');
      const seat = m.seat ?? ctx.seat;
      // Cada uno el suyo; el anfitrión, también el de las IA. Solo colores libres.
      if (seat !== ctx.seat && !(isHost(r, ctx.seat) && r.seats[seat]?.level)) return err('notHost');
      if (!Number.isInteger(m.color) || !PLAYER_COLORS[m.color] || r.seats.some((s, i) => i !== seat && s.color === m.color)) return err('colorTaken');
      r.seats[seat].color = m.color;
      return broadcast(r);
    }
    case 'start': {
      if (!isHost(r, ctx.seat) || r.state) return err('notHost');
      if (r.seats.length < MIN_PLAYERS) return err('fewPlayers');
      r.state = newGame(r.board, r.seats.map((s) => ({ name: s.name, color: s.color })), DEFAULT_RULES, rng);
      stats.onlineGame();
      for (const s of r.seats) Object.assign(s, { away: false, strikes: 0 });
      // Quien no está conectado al empezar lo cubrirá la IA si no vuelve a tiempo (como en Hotel).
      for (const s of r.seats) if (!s.level && !s.socket) watchAway(r, s);
      return broadcast(r);
    }
    case 'action': {
      if (!r?.state) return err('notStarted');
      // Mientras la IA le sustituye, sus jugadas no valen: primero tiene que decir que ha vuelto.
      if (r.seats[ctx.seat]?.away) return err('away');
      // Abandonar online es salir de la partida: la IA sigue en su asiento (como en Hotel).
      if (m.action?.t === 'resign') return onMessage(ws, ctx, { t: 'leave' });
      const error = play(r, ctx.seat, m.action);
      if (!error) r.seats[ctx.seat].strikes = 0;
      return error ? err(error) : undefined;
    }
    case 'chat': {
      if (!r || typeof m.text !== 'string') return;
      // (Sin enlaces: en un juego de mesa no hacen falta, y es lo primero que traería el spam.)
      const text = m.text.replace(CONTROL_CHARS, ' ').replace(/\s+/g, ' ').trim().slice(0, CHAT_MAX_LEN)
        .replace(/\b(?:https?:\/\/|www\.)\S+/gi, '…');
      const me = r.seats[ctx.seat];
      if (!text || !me || (me.chattedAt && Date.now() - me.chattedAt < CHAT_GAP_MS)) return;
      me.chattedAt = Date.now();
      const msg: ChatMsg = { from: ctx.seat, name: me.name, text, at: Date.now() };
      r.chat.push(msg);
      if (r.chat.length > CHAT_KEEP) r.chat.splice(0, r.chat.length - CHAT_KEEP);
      for (const s of r.seats) if (s.socket) send(s.socket, { t: 'chat', msg });
      // Una de las IA (si hay) contesta a veces.
      const bots = r.seats.map((s, i) => (s.level ? i : -1)).filter((i) => i >= 0).sort(() => Math.random() - 0.5);
      for (const b of bots) {
        const line = reply(text, me.name, b, r.state);
        if (line) { later(r, b, 900 + randomInt(1600), (i) => postChat(r, i, line)); break; }
      }
      return;
    }
    case 'react': {
      if (!r || !REACTIONS.includes(m.emoji)) return;
      const me = r.seats[ctx.seat];
      if (!me || (me.reactedAt && Date.now() - me.reactedAt < 600)) return;
      me.reactedAt = Date.now();
      sendReaction(r, ctx.seat, m.emoji);
      return;
    }
    case 'voice': {
      if (!r || typeof m.on !== 'boolean') return;
      r.seats[ctx.seat].voice = m.on;
      r.seats[ctx.seat].listen = (m.on && m.listen === true) || undefined;
      return broadcast(r);
    }
    case 'rtc': {
      // Señalización del chat de voz: se reenvía tal cual al otro jugador (el audio no pasa por aquí).
      const to = r?.seats[Number(m.to)];
      // Solo entre quienes están en el chat de voz: si no, alguien de fuera podía pedir el audio
      // de otro sin salir en la lista.
      if (!r || !to?.socket || !to.voice || !r.seats[ctx.seat]?.voice || !m.data || typeof m.data !== 'object' || JSON.stringify(m.data).length > 16_000) return;
      send(to.socket, { t: 'rtc', from: ctx.seat, data: m.data });
      return;
    }
    case 'back': {
      const s = r?.seats[ctx.seat];
      if (!r || !s?.away) return;
      comeBack(r, s);
      return broadcast(r);
    }
    case 'rematch': {
      if (!isHost(r, ctx.seat) || r.state?.phase.t !== 'over') return err('notHost');
      r.state = null;
      // A la sala de espera vuelven los que siguen aquí (y las IA), no quien ya se fue.
      r.seats = r.seats.filter((s) => s.level || s.socket);
      return broadcast(r);
    }
    case 'leave': {
      // (Sin sala, p. ej. porque ya se borró: igualmente se sale.)
      if (!r) return send(ws, { t: 'left' });
      if (r.state && r.state.phase.t !== 'over' && !r.state.players[ctx.seat]?.out) handOver(r, ctx.seat);
      else if (!r.state) {
        // Los demás se renumeran: cada conexión busca su asiento por su socket (seatIn).
        r.seats.splice(ctx.seat, 1);
        // El anfitrión es el primer asiento: nunca una IA.
        const human = r.seats.findIndex((s) => !s.level);
        if (human > 0) r.seats.unshift(...r.seats.splice(human, 1));
      } else r.seats[ctx.seat].socket = null;
      Object.assign(ctx, { room: null, seat: -1 });
      send(ws, { t: 'left' });
      if (r.seats.every((s) => !s.socket)) r.emptySince = Date.now();
      if (!r.seats.some((s) => !s.level)) {
        clearTimeout(r.botTimer);
        rooms.delete(r.code);
        saveRooms();
      }
      else broadcast(r);
      return;
    }
    default:
      return err('unknown');
  }
}

/** Asiento actual de una conexión (cambia si alguien sale de la sala de espera). */
const seatIn = (r: Room | null, ws: WebSocket) => (r ? r.seats.findIndex((s) => s.socket === ws) : -1);

// --- HTTP: la web compilada -----------------------------------------------------

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.webp': 'image/webp', '.json': 'application/json', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8', '.xml': 'application/xml',
};

/** Lo que pasa ahora mismo, para la portada: partidas online en marcha, personas conectadas a
 *  alguna sala, partidas locales y gente en la web aparte de quien pregunta (`self`, su
 *  identificador del contador de uso). Solo cifras del momento, sin nombres ni totales. */
function liveNow(self: string) {
  let games = 0, players = 0;
  for (const r of rooms.values()) {
    const humans = r.seats.filter((s) => !s.level && s.socket?.readyState === WebSocket.OPEN).length;
    if (r.state && r.state.phase.t !== 'over' && humans >= MIN_HUMANS) games++;
    players += humans;
  }
  return { games, players, local: stats.localNow(), others: stats.othersNow(self) };
}

/** Salas de espera con hueco y alguien conectado (la lista de la portada). */
function openRooms(): OpenRoom[] {
  return [...rooms.values()]
    .filter((r) => !r.state && r.seats.length < MAX_PLAYERS && humansOnline(r))
    .map((r) => ({ room: r.code, host: r.seats[hostOf(r)].name, board: r.board, players: r.seats.length }));
}

/** Cabeceras de seguridad para todo lo que sirve el servidor (como en Hotel). */
const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'camera=(), geolocation=(), microphone=(self)',
  'Content-Security-Policy': [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "font-src 'self'",
    "img-src 'self' data: blob:",
    "connect-src 'self' ws: wss:",
    "media-src 'self' blob:",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join('; '),
};

const http = createServer((req, res) => {
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) res.setHeader(k, v);
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405).end(); return; }
  let url: string;
  try {
    url = decodeURIComponent((req.url ?? '/').split('?')[0]);
  } catch {
    res.writeHead(400).end(); // dirección mal formada (antes tumbaba el servidor)
    return;
  }
  if (url.includes('\0')) { res.writeHead(400).end(); return; }
  // Aviso de la web para el contador de uso: se apunta y no devuelve nada.
  if (url === '/api/hi') {
    const q = new URL(req.url ?? '/', 'http://x').searchParams;
    const e = q.get('e') as StatsEvent, s = q.get('s') ?? '', m = q.get('m') as StatsMode;
    if (STATS_EVENTS.includes(e) && STATS_MODES.includes(m) && /^[a-z0-9]{8,40}$/.test(s)) stats.hit(e, s, m);
    res.writeHead(204, { 'Cache-Control': 'no-store' }).end();
    return;
  }
  if (url === '/api/live') {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(JSON.stringify(liveNow(new URL(req.url ?? '/', 'http://x').searchParams.get('s') ?? '')));
    return;
  }
  if (url === '/api/rooms') {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(JSON.stringify(openRooms()));
    return;
  }
  // Nunca archivos ocultos (.DS_Store de macOS, etc.).
  if (url.split('/').some((seg) => seg.startsWith('.'))) { res.writeHead(404).end(); return; }
  const path = normalize(url).replace(/^(\.\.[/\\])+/, '');
  let file = join(DIST, path);
  if (!file.startsWith(DIST) || !existsSync(file) || statSync(file).isDirectory()) file = join(DIST, 'index.html');
  if (!existsSync(file)) {
    res.writeHead(404).end('Compila la web primero: npm run build');
    return;
  }
  // Caché (como en Hotel): lo de assets/ lleva un hash en el nombre, así que se guarda para
  // siempre; lo demás (la página, el favicon, la imagen al compartir, robots.txt…) se llama
  // siempre igual: que el navegador y Cloudflare pregunten cada vez (si no, Cloudflare guardaba
  // la versión vieja horas).
  res.writeHead(200, {
    'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream',
    'Cache-Control': path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
  });
  createReadStream(file).pipe(res);
});

/** IP del jugador: la que pasa Cloudflare si la conexión llega por el túnel (desde este equipo). */
function ipOf(req: IncomingMessage): string {
  const remote = (req.socket.remoteAddress ?? '?').replace(/^::ffff:/, '');
  const cf = req.headers['cf-connecting-ip'];
  return ['127.0.0.1', '::1'].includes(remote) && typeof cf === 'string' && cf.length < 64 ? cf.trim() : remote;
}

/**
 * Solo conexiones desde la propia web (o sin Origin, p. ej. las pruebas): una página ajena que
 * visite un jugador no puede abrir salas en su nombre. SOLARES_ORIGINS: otras permitidas.
 */
const EXTRA_ORIGINS = (process.env.SOLARES_ORIGINS ?? '').split(',').map((o) => o.trim()).filter(Boolean);
function originOk(req: IncomingMessage): boolean {
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    const { host, hostname } = new URL(origin);
    return host === req.headers.host || hostname === 'localhost' || hostname === '127.0.0.1' || EXTRA_ORIGINS.includes(origin);
  } catch {
    return false;
  }
}

const wss = new WebSocketServer({ server: http, path: WS_PATH, maxPayload: MAX_MSG_BYTES, verifyClient: ({ req }: { req: IncomingMessage }) => originOk(req) });

/** La conexión ya no está (se cerró, o se fue a otra sala): su asiento queda libre para volver. */
function detach(r: Room, ws: WebSocket) {
  const s = r.seats[seatIn(r, ws)];
  if (s) {
    Object.assign(s, { socket: null, voice: false, listen: undefined });
    watchAway(r, s);
  }
  if (r.seats.every((x) => !x.socket)) r.emptySince = Date.now();
  broadcast(r);
}

wss.on('connection', (ws, req) => {
  const ctx: Ctx = { room: null, seat: -1, ip: ipOf(req) };
  // Límite de ritmo (como en Hotel): si una conexión manda demasiado, se corta.
  let tokens = MSG_BURST;
  let last = Date.now();
  // Mensaje demasiado grande o conexión rota: se cierra esa conexión y ya está.
  ws.on('error', () => ws.terminate());
  ws.on('message', (data) => {
    const now = Date.now();
    tokens = Math.min(MSG_BURST, tokens + ((now - last) / 1000) * MSG_PER_SEC);
    last = now;
    if (--tokens < 0) { ws.close(1008, 'rate'); return; }
    let m: ClientMsg;
    try {
      m = JSON.parse(String(data));
    } catch {
      return;
    }
    if (!m || typeof m !== 'object') return;
    ctx.seat = seatIn(ctx.room, ws);
    if (ctx.room && ctx.seat < 0) ctx.room = null;
    try {
      onMessage(ws, ctx, m);
    } catch (e) {
      console.error('Mensaje que ha fallado:', m.t, e);
      send(ws, { t: 'error', error: 'server' });
    }
  });
  ws.on('close', () => {
    if (ctx.room) detach(ctx.room, ws);
  });
});

// Que un fallo inesperado no tumbe todas las partidas (como en Hotel).
process.on('uncaughtException', (e) => console.error('Error no controlado:', e));
process.on('unhandledRejection', (e) => console.error('Promesa rechazada sin controlar:', e));

setInterval(() => {
  for (const [code, r] of rooms) if (r.emptySince && Date.now() - r.emptySince > EMPTY_ROOM_MS) { rooms.delete(code); saveRooms(); }
}, 60_000).unref();

loadRooms();
// Solo en loopback: el túnel de Cloudflare llega por localhost, y no hace falta
// (ni conviene) aceptar conexiones de la red local.
http.listen(PORT, '127.0.0.1', () => console.log(`Solares: http://localhost:${PORT}`));
