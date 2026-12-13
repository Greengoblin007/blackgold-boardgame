// Ajustes y sonido (como en Hotel): engranaje con idioma, modo, música, velocidad y pantalla; al lado, la
// música y los efectos, que se quitan y ponen de un toque.

import { useEffect, useRef, useState } from 'react';
import { Icon } from './Icon';
import { LANGS, LANG_NAMES, setLang, useLang } from './i18n';
import { isMusicOn, musicStyle, onMusicChange, onMusicStyleChange, setMusicOn, setMusicStyle, type MusicStyle } from './music';
import { isMuted, onMuteChange, setMuted } from './sound';
import { setSpeed, useSpeed, type Speed } from './timing';
import { setPlayMode, usePlayMode, type PlayMode } from './playMode';
import { setScreen, useScreen, type Screen } from './retro';
import { crtAvailable } from './crt';

export function AudioControls() {
  const { t } = useLang();
  const [muted, setM] = useState(isMuted());
  const [music, setMu] = useState(isMusicOn());
  useEffect(() => onMuteChange(setM), []);
  useEffect(() => onMusicChange(setMu), []);
  return (
    <>
      <SettingsMenu />
      <button className={`icon-btn${music ? '' : ' off'}`} onClick={() => setMusicOn(!music)} aria-pressed={music} title={t('music')} aria-label={t('music')}>
        <Icon name={music ? 'music' : 'musicOff'} />
      </button>
      <button className={`icon-btn${muted ? ' off' : ''}`} onClick={() => setMuted(!muted)} aria-pressed={!muted} title={t('effects')} aria-label={t('effects')}>
        <Icon name={muted ? 'volumeOff' : 'volume'} />
      </button>
    </>
  );
}

function SettingsMenu() {
  const { t, lang } = useLang();
  const [open, setOpen] = useState(false);
  const [style, setStyle] = useState<MusicStyle>(musicStyle());
  const speed = useSpeed();
  const mode = usePlayMode();
  const screen = useScreen();
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => onMusicStyleChange(() => setStyle(musicStyle())), []);
  useEffect(() => {
    if (!open) return;
    const out = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', out);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', out); document.removeEventListener('keydown', esc); };
  }, [open]);
  const row = <T extends string>(label: string, value: T, options: [T, string, string?][], set: (v: T) => void) => (
    <span className="mode-row" role="radiogroup" aria-label={label}>
      <span className="mode-label">{label}</span>
      {options.map(([v, text, title]) => (
        <button key={v} role="radio" aria-checked={v === value} className={v === value ? 'on' : ''} title={title} onClick={() => set(v)}>{text}</button>
      ))}
    </span>
  );
  return (
    <span className="settings" ref={ref}>
      <button className="icon-btn" onClick={() => setOpen((o) => !o)} aria-expanded={open} title={t('settings')} aria-label={t('settings')}>
        <Icon name="gear" />
      </button>
      {open && (
        <span className="settings-menu" role="dialog" aria-label={t('settings')}>
          {row(t('language'), lang, LANGS.map((l) => [l, LANG_NAMES[l]]), setLang)}
          {/* Modo de juego (como en Hotel): a mano o todo solo; lo que supone, justo debajo. */}
          {row<PlayMode>(t('playMode'), mode, [['paused', `⏸ ${t('modePaused')}`], ['dynamic', `⚡ ${t('modeDynamic')}`]], setPlayMode)}
          <p className="mode-desc">{mode === 'paused' ? t('modePausedDesc') : t('modeDynamicDesc')}</p>
          {row<MusicStyle>(t('music'), style, [['vaporwave', '🌴 Vaporwave'], ['generated', `🎹 ${t('musicOriginal')}`]], setMusicStyle)}
          {row<Speed>(t('speed'), speed, [['slow', t('slow')], ['normal', t('normal')], ['fast', t('fast')]], setSpeed)}
          {/* Pantalla: normal, con líneas de televisor antiguo (scanlines) o de televisor entero (CRT,
              solo donde funciona: Chrome/Edge de ordenador; en los demás no sale). */}
          {row<Screen>(t('screen'), screen, [
            ['normal', t('normal')],
            ['retro', `📺 ${t('screenRetro')}`, t('screenRetroTitle')],
            ...(crtAvailable() ? [['crt', '🖥️ CRT', t('screenCrtTitle')] as [Screen, string, string]] : []),
          ], setScreen)}
        </span>
      )}
    </span>
  );
}
