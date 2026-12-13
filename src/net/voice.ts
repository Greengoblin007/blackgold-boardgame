// Chat de voz del modo online: malla WebRTC (cada navegador conecta con los demás,
// como mucho 3 conexiones). El audio va directo entre navegadores; el servidor del
// juego solo reenvía la señalización (ofertas, respuestas y candidatos ICE).

import { audioCore } from '../ui/sound';
import type { RtcSignal } from './protocol';

const STUN: RTCIceServer[] = [
  { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] },
];
/** Los que manda el servidor al entrar en la sala (el TURN de Cloudflare, si está configurado). */
let iceFromServer: RTCIceServer[] = [];
export function setIceServers(servers: RTCIceServer[]) { iceFromServer = servers; }
/** Nivel (RMS) a partir del cual se considera que alguien habla. */
const SPEAKING_LEVEL = 0.035;

interface Peer {
  pc: RTCPeerConnection;
  audio: HTMLAudioElement;
  analyser: AnalyserNode | null;
  /** Candidatos que llegan antes de tener la descripción remota. */
  pendingIce: RTCIceCandidateInit[];
}

export interface VoiceSnapshot {
  /** Estado del micrófono propio. */
  /** `listen`: en el chat de voz sin micrófono, solo escuchando. */
  mic: 'off' | 'asking' | 'on' | 'listen' | 'denied' | 'missing' | 'unsupported';
  muted: boolean;
  /** Escuchando, se intentó hablar y el micrófono no se pudo usar (se sigue escuchando). */
  micBlocked?: 'denied' | 'missing';
  /** Quién habla ahora (incluido uno mismo). */
  speaking: Record<number, boolean>;
  /** Jugadores silenciados por mí. */
  peerMuted: Record<number, boolean>;
  /** Con quién hay audio conectado. */
  connected: Record<number, boolean>;
}

export class VoiceMesh {
  private local: MediaStream | null = null;
  private localAnalyser: AnalyserNode | null = null;
  private peers = new Map<number, Peer>();
  /** Con quién se puede conectar: los que están en el chat de voz (lo último de `sync`). */
  private allowed = new Set<number>();
  private timer: ReturnType<typeof setInterval> | null = null;
  /** Ya se ha parado (p. ej. se salió de la sala mientras el navegador pedía el micrófono). */
  private stopped = false;
  /** En el chat de voz sin micrófono: solo recibe el audio de los demás. */
  private listening = false;
  /** En el chat de voz, hablando o solo escuchando. */
  private get active() { return !!this.local || this.listening; }
  private snap: VoiceSnapshot = { mic: 'off', muted: false, speaking: {}, peerMuted: {}, connected: {} };

  constructor(
    private me: number,
    private sendSignal: (to: number, data: RtcSignal) => void,
    private onChange: (s: VoiceSnapshot) => void,
  ) {}

  get snapshot() { return this.snap; }

  private emit(patch: Partial<VoiceSnapshot>) {
    this.snap = { ...this.snap, ...patch };
    this.onChange(this.snap);
  }

  /** Pide el micrófono. Devuelve true si se ha concedido. */
  async start(): Promise<boolean> {
    if (!navigator.mediaDevices?.getUserMedia || typeof RTCPeerConnection === 'undefined') {
      this.emit({ mic: 'unsupported' });
      return false;
    }
    this.emit({ mic: 'asking' });
    try {
      this.local = fakeMic() ?? await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
    } catch (e) {
      const why = (e as Error).name === 'NotFoundError' ? 'missing' : 'denied';
      if (!this.stopped) this.emit(this.listening ? { mic: 'listen', micBlocked: why } : { mic: why });
      return false;
    }
    // Si mientras tanto se salió, el micrófono se cierra en el acto (si no, quedaba abierto).
    if (this.stopped) { this.local.getTracks().forEach((t) => t.stop()); this.local = null; return false; }
    this.localAnalyser = this.analyse(this.local);
    this.local.getAudioTracks().forEach((t) => (t.enabled = !this.snap.muted));
    this.timer ??= setInterval(() => this.measure(), 120);
    this.emit({ mic: 'on', micBlocked: undefined });
    // Venía de solo escuchar: se vuelve a llamar a todos, ahora con el micrófono (al recibir
    // una oferta nueva, el otro lado empieza de cero esa conexión).
    if (this.listening) {
      this.listening = false;
      for (const id of [...this.peers.keys()]) { this.drop(id); void this.call(id); }
    }
    return true;
  }

  /** Entra en el chat de voz sin micrófono, solo a escuchar (no pide ningún permiso). */
  listen(): boolean {
    if (typeof RTCPeerConnection === 'undefined') { this.emit({ mic: 'unsupported' }); return false; }
    this.listening = true;
    this.timer ??= setInterval(() => this.measure(), 120);
    this.emit({ mic: 'listen' });
    return true;
  }

  /** Sale del chat de voz sin salir de la sala (se puede volver a entrar). */
  off() {
    this.listening = false;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    for (const id of [...this.peers.keys()]) this.drop(id);
    this.local?.getTracks().forEach((t) => t.stop());
    this.local = null;
    this.localAnalyser = null;
    this.emit({ mic: 'off', micBlocked: undefined, speaking: {}, connected: {} });
  }

  stop() {
    this.stopped = true;
    this.listening = false;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    for (const id of [...this.peers.keys()]) this.drop(id);
    this.local?.getTracks().forEach((t) => t.stop());
    this.local = null;
    this.emit({ mic: 'off', speaking: {}, connected: {} });
  }

  setMuted(muted: boolean) {
    this.local?.getAudioTracks().forEach((t) => (t.enabled = !muted));
    this.emit({ muted });
  }

  setPeerMuted(id: number, muted: boolean) {
    const p = this.peers.get(id);
    if (p) p.audio.muted = muted;
    this.emit({ peerMuted: { ...this.snap.peerMuted, [id]: muted } });
  }

  /** Conecta con quienes están en el chat de voz y suelta a los que ya no. `listeners`: los
   *  que solo escuchan (entre dos que solo escuchan no hay nada que conectar). */
  sync(inVoice: number[], listeners: number[] = []) {
    if (!this.active) return;
    const want = new Set(inVoice.filter((id) => id !== this.me && !(this.listening && listeners.includes(id))));
    this.allowed = want;
    for (const id of [...this.peers.keys()]) if (!want.has(id)) this.drop(id);
    for (const id of want) {
      // Para no cruzar ofertas, inicia siempre el de número más bajo.
      if (!this.peers.has(id) && this.me < id) void this.call(id);
    }
  }

  /** Señalización recibida de otro jugador. */
  async handle(from: number, data: RtcSignal) {
    // (Solo de quien está en el chat de voz: si no, alguien de fuera podía pedir tu audio.)
    if (!this.active || !this.allowed.has(from)) return;
    let peer = this.peers.get(from);
    if (data.sdp) {
      if (data.sdp.type === 'offer') {
        if (peer) this.drop(from); // renegociación: se empieza de cero
        peer = this.create(from);
        await peer.pc.setRemoteDescription(data.sdp);
        const answer = await peer.pc.createAnswer();
        await peer.pc.setLocalDescription(answer);
        this.sendSignal(from, { sdp: peer.pc.localDescription!.toJSON() });
      } else if (peer) {
        await peer.pc.setRemoteDescription(data.sdp);
      }
      if (peer) {
        for (const c of peer.pendingIce.splice(0)) await peer.pc.addIceCandidate(c).catch(() => {});
      }
    } else if (data.candidate) {
      if (!peer) return;
      if (peer.pc.remoteDescription) await peer.pc.addIceCandidate(data.candidate).catch(() => {});
      else peer.pendingIce.push(data.candidate);
    }
  }

  private async call(id: number) {
    const peer = this.create(id, true);
    const offer = await peer.pc.createOffer();
    await peer.pc.setLocalDescription(offer);
    this.sendSignal(id, { sdp: peer.pc.localDescription!.toJSON() });
  }

  private create(id: number, caller = false): Peer {
    const pc = new RTCPeerConnection({ iceServers: [...STUN, ...iceFromServer] });
    const audio = new Audio();
    audio.autoplay = true;
    audio.muted = !!this.snap.peerMuted[id];
    const peer: Peer = { pc, audio, analyser: null, pendingIce: [] };
    this.peers.set(id, peer);
    if (this.local) this.local.getTracks().forEach((t) => pc.addTrack(t, this.local!));
    // Sin micrófono, quien llama pide igualmente el audio del otro (si no, la oferta va vacía).
    else if (caller) pc.addTransceiver('audio', { direction: 'recvonly' });
    pc.onicecandidate = (e) => { if (e.candidate) this.sendSignal(id, { candidate: e.candidate.toJSON() }); };
    pc.ontrack = (e) => {
      const stream = e.streams[0] ?? new MediaStream([e.track]);
      audio.srcObject = stream;
      void audio.play().catch(() => {});
      peer.analyser = this.analyse(stream);
    };
    pc.onconnectionstatechange = () => {
      const st = pc.connectionState;
      this.emit({ connected: { ...this.snap.connected, [id]: st === 'connected' } });
      // Si se cae, el que inició vuelve a llamar.
      if ((st === 'failed' || st === 'disconnected') && this.me < id) {
        setTimeout(() => {
          if (this.peers.get(id)?.pc === pc && pc.connectionState !== 'connected') { this.drop(id); void this.call(id); }
        }, 3000);
      }
    };
    return peer;
  }

  private drop(id: number) {
    const p = this.peers.get(id);
    if (!p) return;
    p.pc.close();
    p.audio.srcObject = null;
    this.peers.delete(id);
    const { [id]: _c, ...connected } = this.snap.connected;
    const { [id]: _s, ...speaking } = this.snap.speaking;
    this.emit({ connected, speaking });
  }

  /**
   * Intensidad (0..1) de `n` bandas de frecuencia de la voz del jugador, para dibujar
   * sus ondas. Ceros si no está conectado o está silenciado.
   */
  bands(id: number, n: number): number[] {
    const an = id === this.me
      ? (this.snap.muted ? null : this.localAnalyser)
      : (this.snap.peerMuted[id] ? null : this.peers.get(id)?.analyser ?? null);
    const out = new Array<number>(n).fill(0);
    if (!an) return out;
    const data = new Uint8Array(an.frequencyBinCount);
    an.getByteFrequencyData(data);
    const binHz = an.context.sampleRate / an.fftSize;
    // Zona de la voz (≈120..3200 Hz), repartida en bandas de ancho creciente.
    const lo = Math.max(1, Math.round(120 / binHz));
    const hi = Math.min(data.length - 1, Math.round(3200 / binHz));
    for (let b = 0; b < n; b++) {
      const from = Math.round(lo * (hi / lo) ** (b / n));
      const to = Math.max(from + 1, Math.round(lo * (hi / lo) ** ((b + 1) / n)));
      let sum = 0;
      for (let k = from; k < to; k++) sum += data[k];
      const v = sum / (to - from) / 255;
      out[b] = Math.min(1, Math.max(0, (v - 0.25) * 1.9)); // sin ruido de fondo, con algo de ganancia
    }
    return out;
  }

  /** Analizador de nivel para saber quién habla (no se oye por aquí). */
  private analyse(stream: MediaStream): AnalyserNode | null {
    const core = audioCore();
    if (!core) return null;
    const src = core.ctx.createMediaStreamSource(stream);
    const an = core.ctx.createAnalyser();
    an.fftSize = 512;
    src.connect(an);
    return an;
  }

  private level(an: AnalyserNode | null): number {
    if (!an) return 0;
    const buf = new Float32Array(an.fftSize);
    an.getFloatTimeDomainData(buf);
    let sum = 0;
    for (const v of buf) sum += v * v;
    return Math.sqrt(sum / buf.length);
  }

  private measure() {
    const speaking: Record<number, boolean> = {};
    speaking[this.me] = !!this.local && !this.snap.muted && this.level(this.localAnalyser) > SPEAKING_LEVEL;
    for (const [id, p] of this.peers) speaking[id] = !this.snap.peerMuted[id] && this.level(p.analyser) > SPEAKING_LEVEL;
    const changed = Object.keys({ ...speaking, ...this.snap.speaking }).some((k) => !!speaking[+k] !== !!this.snap.speaking[+k]);
    if (changed) this.emit({ speaking });
  }
}

/** Solo en desarrollo, para probar sin micrófono: window.__solaresFakeMic = true emite un tono. */
function fakeMic(): MediaStream | null {
  if (!import.meta.env.DEV || !(window as unknown as { __solaresFakeMic?: boolean }).__solaresFakeMic) return null;
  const core = audioCore();
  if (!core) return null;
  const osc = core.ctx.createOscillator();
  const gain = core.ctx.createGain();
  gain.gain.value = 0.3;
  const dest = core.ctx.createMediaStreamDestination();
  osc.connect(gain).connect(dest);
  osc.start();
  return dest.stream;
}
