// Controles del chat de voz (como en Hotel): botones de la barra, icono junto a cada jugador
// y ondas que siguen su voz.

import { phrase } from '../i18n/langs';
import { useEffect, useRef } from 'react';
import { Icon } from './Icon';
import { useLang } from './i18n';
import type { VoiceUi } from './useVoice';

/** Texto en español o en inglés (como `tr` en Hotel). */
function useTr() {
  const { lang } = useLang();
  return (es: string, en: string) => phrase(lang, es, en);
}

/** Botones de la voz propia. Fuera del chat de voz: micrófono (entrar a hablar, pide el permiso)
 *  y auriculares (entrar solo a escuchar, sin pedir nada). Dentro, el micrófono se silencia. */
export function VoiceButton({ voice }: { voice: VoiceUi | null }) {
  const tr = useTr();
  if (!voice) return null;
  const { mic, muted, micBlocked } = voice.snap;
  if (mic === 'unsupported') {
    return <span className="icon-btn voice-btn off warn-icon" title={tr('Este navegador no deja usar el micrófono aquí (hace falta https o localhost)', "This browser won't allow the microphone here (https or localhost needed)")}><Icon name="micOff" /></span>;
  }
  if (mic === 'asking') return <span className="icon-btn voice-btn pending" title={tr('Pidiendo el micrófono…', 'Asking for the microphone…')}><Icon name="mic" /></span>;
  if (mic === 'on') {
    return (
      <button className={`icon-btn voice-btn${muted ? ' off' : ''}`} onClick={voice.toggleMute} aria-pressed={!muted} aria-label={tr('Micrófono', 'Microphone')} title={muted ? tr('Abrir el micrófono', 'Unmute microphone') : tr('Silenciar mi micrófono', 'Mute my microphone')}>
        <Icon name={muted ? 'micOff' : 'mic'} />
      </button>
    );
  }
  // Fuera del chat de voz (o solo escuchando): brillan un poco si ya hay alguien dentro.
  const invite = mic !== 'listen' && voice.inVoice.length ? ' invite' : '';
  const blocked = mic === 'denied' || mic === 'missing' ? mic : micBlocked;
  const talk = blocked === 'missing'
    ? <button className="icon-btn voice-btn off warn-icon" onClick={voice.join} title={tr('No se encuentra ningún micrófono. Conecta uno y pulsa para reintentar', 'No microphone found. Connect one and tap to retry')}><Icon name="micOff" /></button>
    : blocked === 'denied'
      ? (
        <button className="icon-btn voice-btn off warn-icon" onClick={voice.join} title={tr('Permiso del micrófono denegado. Pulsa para volver a intentarlo (o permítelo en el candado de la barra de direcciones)', 'Microphone permission denied. Tap to try again (or allow it in the padlock in the address bar)')}>
          <Icon name="micOff" />
        </button>
      )
      : (
        <button className={`icon-btn voice-btn off${invite}`} onClick={voice.join} aria-label={mic === 'listen' ? tr('Hablar también', 'Talk too') : tr('Activar el chat de voz', 'Join voice chat')}
          title={mic === 'listen' ? tr('Hablar también (te pedirá permiso para usar el micrófono)', 'Talk too (asks permission to use your microphone)') : tr('Activar el chat de voz (te pedirá permiso para usar el micrófono). Los demás del chat de voz verán tu IP.', 'Join voice chat (asks permission to use your microphone). Others in voice chat will see your IP.')}>
          <Icon name="micOff" />
        </button>
      );
  const ear = mic === 'listen'
    ? (
      <button className="icon-btn voice-btn listening" onClick={voice.leave} aria-pressed aria-label={tr('Solo escuchar', 'Listen only')}
        title={tr('Estás escuchando sin micrófono. Pulsa para salir del chat de voz', "You're listening without a microphone. Tap to leave voice chat")}>
        <Icon name="headphones" />
      </button>
    )
    : (
      <button className={`icon-btn voice-btn off${invite}`} onClick={voice.listen} aria-pressed={false} aria-label={tr('Solo escuchar', 'Listen only')}
        title={tr('Solo escuchar, sin micrófono (no pide ningún permiso). Los demás del chat de voz verán tu IP.', 'Listen only, without a microphone (no permission needed). Others in voice chat will see your IP.')}>
        <Icon name="headphones" />
      </button>
    );
  return <span className="voice-btns">{talk}{ear}</span>;
}

/** Icono de voz junto a cada jugador: se ilumina al hablar; pulsarlo lo silencia para mí
 *  (el mío, mi micrófono). */
export function MicBadge({ voice, player, me, color }: { voice: VoiceUi | null; player: number; me: number | null; color: string }) {
  const tr = useTr();
  if (!voice) return null;
  const inVoice = voice.inVoice.includes(player);
  const self = player === me;
  const speaking = !!voice.snap.speaking[player];
  const mutedByMe = !!voice.snap.peerMuted[player];
  const listener = inVoice && voice.listeners.includes(player);
  const off = !inVoice || (self && voice.snap.muted) || mutedByMe;
  const joinable = self && (voice.snap.mic === 'off' || voice.snap.mic === 'listen');
  const title = self && listener ? tr('Solo escuchas. Pulsa para hablar también (te pedirá el micrófono)', 'You are only listening. Tap to talk too (asks for your microphone)')
    : listener ? tr('Solo escucha (sin micrófono)', 'Listening only (no microphone)')
    : joinable ? tr('Pulsa para activar el chat de voz', 'Tap to join voice chat') : !inVoice ? tr('No está en el chat de voz', 'Not in voice chat') : self ? (voice.snap.muted ? tr('Tu micrófono está silenciado (pulsa para abrirlo)', 'Your microphone is muted (tap to unmute)') : tr('Tu micrófono (pulsa para silenciarlo)', 'Your microphone (tap to mute)')) : mutedByMe ? tr('Silenciado para ti (pulsa para oírle)', 'Muted for you (tap to hear them)') : tr('Pulsa para silenciarle', 'Tap to mute them');
  return (
    <button
      className={`mic-badge${off ? ' off' : ''}${listener ? ' listen' : ''}${speaking && !off ? ' speaking' : ''}`}
      style={{ '--pc': color } as React.CSSProperties}
      disabled={self ? !joinable && voice.snap.mic !== 'on' : !inVoice || listener}
      onClick={(e) => { e.stopPropagation(); if (joinable) voice.join(); else if (self) voice.toggleMute(); else voice.togglePeer(player); }}
      title={title}
      aria-label={title}
    >
      <Icon name={listener ? 'headphones' : off ? 'micOff' : 'mic'} size={14} />
    </button>
  );
}

const WAVE_BARS = 5;

/** Ondas sonoras junto al nombre: barras que siguen la voz real del jugador. */
export function VoiceWave({ voice, player, color }: { voice: VoiceUi | null; player: number; color: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const bands = voice?.bands;
  const active = !!voice && voice.inVoice.includes(player);
  useEffect(() => {
    if (!bands || !active) return;
    let raf = 0;
    const loop = () => {
      const el = ref.current;
      if (el) {
        const b = bands(player, WAVE_BARS);
        const bars = el.children;
        // De centro hacia fuera, para que la onda quede simétrica.
        const order = [2, 1, 3, 0, 4];
        for (let i = 0; i < bars.length; i++) {
          (bars[order[i]] as HTMLElement).style.transform = `scaleY(${(0.14 + 0.86 * b[i]).toFixed(3)})`;
        }
        el.classList.toggle('live', b.some((v) => v > 0.08));
      }
      raf = requestAnimationFrame(loop);
    };
    loop();
    return () => cancelAnimationFrame(raf);
  }, [bands, active, player]);
  if (!active) return null;
  return (
    <span className="voice-wave" ref={ref} style={{ '--pc': color } as React.CSSProperties} aria-hidden>
      {Array.from({ length: WAVE_BARS }, (_, i) => <i key={i} />)}
    </span>
  );
}
