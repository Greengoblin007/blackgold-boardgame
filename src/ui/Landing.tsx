// Portada y sala de espera online, como en Hotel: el tablero de fondo bajo un velo morado, el
// título en letras doradas, «Jugar ya contra la IA» y las tarjetas de partida local y online.

import { phrase } from '../i18n/langs';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { overlayRoot } from './overlays';
import { BOARDS, DEFAULT_BOARD, getBoard, isBoardId } from '../boards';
import { botName, botNameIn } from '../engine/botNames';
import type { AiLevel, Seats } from '../engine/ai';
import { DEFAULT_RULES, MAX_PLAYERS, MIN_PLAYERS, NAME_MAX, PLAYER_COLORS, newGame, type GameState } from '../engine/engine';
import type { OpenRoom } from '../net/protocol';
import { AiLevelButton } from './AiLevel';
import { AudioControls } from './AudioControls';
import { LangSelect } from './LangSelect';
import { BoardView } from './BoardView';
import { ColorPicker, freeColor, preferredColor, savePreferredColor } from './ColorPicker';
import { Icon } from './Icon';
import { useLang } from './i18n';
import { money } from './format';
import { saveName, savedName, type useOnline } from './net';
import { ChatPanel } from './ChatPanel';
import { useDialog } from './useDialog';
import { TRACKS } from './musicTracks';
import type { SavedGame } from './savedGame';
import type { VoiceUi } from './useVoice';
import { MicBadge, VoiceButton } from './VoiceControls';
import { ask } from './Confirm';
import { HistoryModal } from './HistoryModal';
import { LocalNow, OnlineNow, WebNow } from './LiveNow';
// (Las reglas, en su propia ventana; se exportan también desde aquí para la pantalla de juego.)
import { RulesModal } from './RulesModal';
export { RulesModal };

type Net = ReturnType<typeof useOnline>;

const store = {
  get: (k: string) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* sin almacenamiento */ } },
};

/** El centro del tablero: el logotipo sobre su banda, en diagonal, y el nombre de la edición debajo. */
/** El nombre del juego en el idioma de la interfaz: el título de su tablero (Oro Negro, Black Gold…). */
export const gameName = () => getBoard(DEFAULT_BOARD).title;

/** El rótulo del centro del tablero: el nombre del juego, sin más (de momento, siempre Oro Negro). */
export function CenterBrand({ title }: { title: string }) {
  return (
    <div className="center-main">
      <div className="center-banner">
        <span className="ribbon" aria-hidden />
        <p className="center-logo">{title.toUpperCase()}</p>
      </div>
    </div>
  );
}

/** El tablero de fondo (girado y bajo el velo): el de la edición elegida, sin fichas. */
function BackdropBoard({ board }: { board: string }) {
  const { lang } = useLang();
  const G = useMemo(() => newGame(board, [{ name: '', color: 0 }, { name: '', color: 1 }], DEFAULT_RULES, () => 0), [board]);
  return (
    <div className="backdrop-board" aria-hidden>
      <BoardView G={G} B={getBoard(board)} lang={lang} tokens={[]} selected={null} onSelect={() => {}}>
        <CenterBrand title={getBoard(board).title} />
      </BoardView>
    </div>
  );
}

export function LandingBg({ board }: { board: string }) {
  return (
    <div className="landing-bg" aria-hidden>
      <BackdropBoard board={board} />
    </div>
  );
}

/** Marco de las pantallas de portada: fondo, sonido arriba a la derecha, título y pie. */
function LandingShell({ children, sub, title, kicker, compact = false, board }: {
  children: ReactNode; sub?: ReactNode; title?: string; kicker?: ReactNode; compact?: boolean; board: string;
}) {
  const { t } = useLang();
  // (El nombre del juego, en el idioma de la interfaz: ORO NEGRO, BLACK GOLD, OR NOIR…)
  title ??= gameName().toUpperCase();
  const [rules, setRules] = useState(false);
  return (
    <div className={`landing${compact ? ' compact' : ''}`}>
      <LandingBg board={board} />
      <div className="menu-sound"><LangSelect /><AudioControls /></div>
      <header className="hero">
        {kicker && <p className="hero-kicker">{kicker}</p>}
        {/* Cada letra por separado, para que entren una tras otra. */}
        <h1 className="hero-title" aria-label={title} style={{ '--len': Math.max(...title.split(' ').map((w) => w.length)) } as React.CSSProperties}>
          {/* Por palabras (un nombre largo, como SCHWARZES GOLD, pasa a dos líneas) y cada letra por separado. */}
          {title.split(' ').map((w, k, ws) => (
            <b key={`${title}-${k}`} className="hero-word">
              {w.split('').map((c, i) => {
                const n = ws.slice(0, k).join('').length + k + i;
                return <span key={i} style={{ animationDelay: `${0.08 * n}s` }}>{c}</span>;
              })}
            </b>
          ))}
        </h1>
        {sub && <p className="hero-sub">{sub}</p>}
      </header>
      {children}
      {/* Pie (como en Hotel): quién lo hace y, debajo, reglas, créditos, compartir, GitHub y privacidad. */}
      <footer className="landing-footer">
        <span className="landing-credits">
          © {new Date().getFullYear()} · {t('footer', { name: gameName() })}
          <FooterLinks onRules={() => setRules(true)} />
        </span>
        {/* Webs amigas: Hotel, nuestro otro juego (que enlaza a este con su banner). */}
        <div className="friend-sites">
          <span className="friend-label">{t('friendSites')}</span>
          <a className="friend-banner" href="https://hotel-boardgame.net/" target="_blank" rel="noopener" title={t('friendHotel')}>
            <img src="/links/hotel-234x60.png" srcSet="/links/hotel-234x60@2x.png 2x" width={234} height={60} alt={t('friendHotel')} />
          </a>
        </div>
      </footer>
      {rules && <RulesModal onClose={() => setRules(false)} />}
    </div>
  );
}

type FooterWin = 'credits' | 'privacy' | null;

/** Pasar la web a alguien: la hoja de compartir del sistema (móvil, Mac…) o, si no hay, el
 *  enlace copiado. Devuelve si se copió (para decirlo). */
async function share(title: string, text: string): Promise<boolean> {
  const url = `${location.origin}/`;
  if (navigator.share) {
    try { await navigator.share({ title, text, url }); return false; }
    catch (e) { if ((e as Error).name === 'AbortError') return false; } // (cancelado: nada más)
  }
  try { await navigator.clipboard.writeText(url); return true; } catch { prompt(text, url); return false; }
}

/** El código, para quien quiera verlo o colaborar. */
const GITHUB = 'https://github.com/Greengoblin007/blackgold-boardgame';

/** El logo de GitHub (relleno, no de línea como los de Icon), del alto de la letra. */
const GitHubMark = () => (
  <svg className="gh-mark" viewBox="0 0 16 16" width="1em" height="1em" fill="currentColor" aria-hidden focusable="false">
    <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8z" />
  </svg>
);

/** Enlaces del pie de la portada: reglas, créditos, compartir, GitHub y la nota de privacidad. */
function FooterLinks({ onRules }: { onRules: () => void }) {
  const { lang } = useLang();
  const tr = (es: string, en: string, p?: Record<string, string | number>) => phrase(lang, es, en, p);
  const [open, setOpen] = useState<FooterWin>(null);
  const [copied, setCopied] = useState(false);
  const close = () => setOpen(null);
  const name = getBoard(DEFAULT_BOARD).title;
  const pitch = tr('¿Echamos una de {name}? Hazte con los países del petróleo y arruina a tus rivales, gratis en el navegador.',
    'Fancy a game of {name}? Take over the oil countries and bankrupt your rivals, free in your browser.', { name });
  return (
    <span className="footer-links">
      <button className="footer-link" onClick={onRules}>{tr('Reglas', 'Rules')}</button>
      {' · '}
      <button className="footer-link" onClick={() => setOpen('credits')}>{tr('Créditos', 'Credits')}</button>
      {' · '}
      <button className="footer-link" onClick={async () => { if (await share(name, pitch)) { setCopied(true); setTimeout(() => setCopied(false), 2000); } }}>
        {copied ? tr('¡Enlace copiado!', 'Link copied!') : tr('Compartir', 'Share')}
      </button>
      {' · '}
      <a className="footer-link" href={GITHUB} target="_blank" rel="noopener noreferrer"
        aria-label="GitHub" title={tr('El código en GitHub: ¡colabora!', 'The code on GitHub: contribute!')}><GitHubMark /><span className="gh-label"> GitHub</span></a>
      {' · '}
      <button className="footer-link" onClick={() => setOpen('privacy')}>{tr('Privacidad', 'Privacy')}</button>
      {/* (Fuera del pie, que lo recortaría.) */}
      {open && createPortal(open === 'credits' ? <CreditsModal onClose={close} tr={tr} /> : <PrivacyModal onClose={close} tr={tr} />, overlayRoot())}
    </span>
  );
}

type Tr = (es: string, en: string) => string;

/** De dónde sale cada cosa: el juego, la música y las tipografías. */
function CreditsModal({ onClose, tr }: { onClose: () => void; tr: Tr }) {
  const ref = useDialog<HTMLDivElement>(onClose);
  return (
    <div className="modal" onClick={onClose}>
      <div className="modal-box credits" ref={ref} role="dialog" aria-modal="true" aria-labelledby="credits-title" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h2 id="credits-title">✨ {tr('Créditos', 'Credits')}</h2>
          <button className="icon-btn modal-close" onClick={onClose} aria-label={tr('Cerrar', 'Close')} title={tr('Cerrar', 'Close')}><Icon name="close" /></button>
        </div>
        <dl>
          <dt>{tr('El juego', 'The game')}</dt>
          <dd>{tr('Juego original de compraventa de propiedades: tableros, tarjetas, ilustraciones y reglas propias. Proyecto personal sin ánimo de lucro.', 'An original property-trading game: its own boards, cards, artwork and rules. A personal non-profit project.')}</dd>
          <dt>{tr('Música', 'Music')}</dt>
          <dd>
            <ul>{TRACKS.map((m) => <li key={m.file}>«{m.title}» — {m.author}</li>)}</ul>
            {tr('De Pixabay, con su licencia de contenido. La música «original» la compone el propio juego.', 'From Pixabay, under the Pixabay Content Licence. The “original” music is composed by the game itself.')}
          </dd>
          <dt>{tr('Banderas', 'Flags')}</dt>
          <dd>{tr('De flag-icons (Panayiotis Lipiridis), con licencia MIT.', 'From flag-icons (Panayiotis Lipiridis), under the MIT License.')}</dd>
          <dt>{tr('Tipografías', 'Fonts')}</dt>
          <dd>{tr('Bungee y Bungee Shade (David Jonathan Ross), Nunito (Vernon Adams) y Playfair Display (Claus Eggers Sørensen), con licencia SIL Open Font.', 'Bungee and Bungee Shade (David Jonathan Ross), Nunito (Vernon Adams) and Playfair Display (Claus Eggers Sørensen), under the SIL Open Font License.')}</dd>
          <dt>{tr('Efecto CRT', 'CRT effect')}</dt>
          <dd>{tr('Basado en crtemu, de crtview, de Mattias Gustavsson (MIT / dominio público).', 'Based on crtemu, from crtview, by Mattias Gustavsson (MIT / public domain).')}</dd>
        </dl>
      </div>
    </div>
  );
}

/** Qué se guarda y qué no: sin cookies, sin publicidad, sin registro. */
function PrivacyModal({ onClose, tr }: { onClose: () => void; tr: Tr }) {
  const ref = useDialog<HTMLDivElement>(onClose);
  return (
    <div className="modal" onClick={onClose}>
      <div className="modal-box privacy" ref={ref} role="dialog" aria-modal="true" aria-labelledby="privacy-title" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h2 id="privacy-title">🔒 {tr('Privacidad', 'Privacy')}</h2>
          <button className="icon-btn modal-close" onClick={onClose} aria-label={tr('Cerrar', 'Close')} title={tr('Cerrar', 'Close')}><Icon name="close" /></button>
        </div>
        <ul>
          <li>{tr('Esta web no usa cookies, ni publicidad, ni registro.', 'This site uses no cookies, no ads and no sign-up.')}</li>
          <li>{tr('Contamos las visitas de forma anónima: solo cifras, sin direcciones IP, nombres ni rastreo.', 'We count visits anonymously: just numbers, with no IP addresses, names or tracking.')}</li>
          <li>{tr('Tu navegador guarda en tu equipo la partida local, tus ajustes y tu asiento en las partidas online. Nada de eso se envía a ningún sitio.', 'Your browser keeps your local game, your settings and your seat in online games on your device. None of it is sent anywhere.')}</li>
          <li>{tr('Las partidas online se guardan en el servidor mientras duran (para que un reinicio no las corte), con el nombre que eliges y sin nada más tuyo.', 'Online games are kept on the server while they last (so a restart does not cut them), with the name you choose and nothing else about you.')}</li>
          <li>{tr('El chat de voz va directo entre los jugadores y no se graba. El chat escrito solo vive en la memoria del servidor y se borra con la sala.', 'Voice chat goes straight between players and is never recorded. Text chat only lives in the server memory and is deleted with the room.')}</li>
          <li>{tr('Todo, fuentes incluidas, se sirve desde aquí mismo.', 'Everything, fonts included, is served from here.')}</li>
        </ul>
      </div>
    </div>
  );
}

const INTRO_KEY = 'solares.introSeen';

function FirstTime({ onRules }: { onRules: () => void }) {
  const { t } = useLang();
  const [show, setShow] = useState(() => store.get(INTRO_KEY) !== '1');
  if (!show) return null;
  return (
    <p className="first-time">
      <b>{t('firstTimeQ')}</b> {t('firstTimeText')}{' '}
      <button className="first-time-rules" onClick={onRules}>{t('seeRules')}</button>
      <button className="icon-btn first-time-close" onClick={() => { store.set(INTRO_KEY, '1'); setShow(false); }} aria-label={t('close')} title={t('close')}>
        <Icon name="close" size={14} />
      </button>
    </p>
  );
}

/** Fichas para elegir tablero: título, colores de sus grupos, idioma de sus textos y dinero inicial.
 *  (De momento no salen: se juega siempre en Oro Negro.) */
export function BoardChips({ value, onChange }: { value: string; onChange?: (id: string) => void }) {
  const { t, lang } = useLang();
  const LANG_LABEL: Record<string, string> = { es: 'ES', en: 'EN' };
  return (
    <div className="board-chips">
      {(onChange ? BOARDS : [getBoard(value)]).map((b) => (
        <button key={b.id} type="button" className={`board-chip${b.id === value ? ' on' : ''}`} disabled={!onChange} onClick={() => onChange?.(b.id)} title={b.description}>
          <span className="strip">{Object.values(b.groups).map((g) => <i key={g.id} style={{ background: g.color }} />)}</span>
          <b>{b.title}</b>
          <small>{t('boardLang', { lang: LANG_LABEL[b.language] ?? b.language })} · {money(b, b.layout.startingCash, lang)}</small>
        </button>
      ))}
    </div>
  );
}

interface LocalSeat {
  name: string;
  /** Las IA: su nivel; las personas, null. */
  level: AiLevel | null;
  color: number;
}

export function Home({ net, onLocal, resume, saved }: { net: Net; onLocal: (G: GameState, bots: Seats) => void; resume?: () => void; saved?: SavedGame | null }) {
  const { t, lang } = useLang();
  // (De momento, siempre Oro Negro: sin elegir tablero.)
  const board = DEFAULT_BOARD;
  const [showRules, setShowRules] = useState(false);
  const [history, setHistory] = useState(false);
  const [seats, setSeats] = useState<LocalSeat[]>(() => {
    const a = freeColor([], preferredColor());
    return [{ name: savedName() || t('playerN', { n: 1 }), level: null, color: a }, { name: botName([], lang), level: 'normal', color: freeColor([a]) }];
  });
  const set = (i: number, s: Partial<LocalSeat>) => setSeats(seats.map((x, k) => (k === i ? { ...x, ...s } : x)));
  const names = seats.map((s) => s.name);
  // (Sin nombres repetidos: en el registro y en el chat no se distinguirían.)
  const unique = new Set(seats.map((s) => s.name.trim().toLowerCase())).size === seats.length;
  const valid = seats.every((s) => s.name.trim()) && unique && seats.length >= MIN_PLAYERS;
  /** «Jugador N» con el primer número que nadie usa. */
  const freeName = () => { let n = 1; while (names.includes(t('playerN', { n }))) n++; return t('playerN', { n }); };
  const start = (list: LocalSeat[], sure = false) => {
    // Si hay una partida a medias, se pregunta antes de perderla (como en Hotel).
    if (saved && !sure) return ask(t('overwriteSavedConfirm'), () => start(list, true), { danger: true });
    store.set(INTRO_KEY, '1');
    onLocal(newGame(board, list.map((s) => ({ name: s.name.trim(), color: s.color })), DEFAULT_RULES, Math.random), list.map((s) => s.level));
  };
  /** «Jugar ya»: tú (con tu nombre y tu color) contra una IA normal, sin tocar nada más. */
  const quickPlay = () => {
    const me = seats.find((s) => !s.level) ?? seats[0];
    const mine: LocalSeat = { name: me.level ? savedName() || t('playerN', { n: 1 }) : me.name, level: null, color: me.color };
    start([mine, { name: botName([mine.name], lang), level: 'normal', color: freeColor([mine.color]) }]);
  };
  const pickColor = (i: number, c: number) => {
    setSeats(seats.map((x, j) => (j === i ? { ...x, color: c } : x.color === c ? { ...x, color: seats[i].color } : x)));
    if (!seats[i].level) savePreferredColor(c);
  };

  return (
    <LandingShell board={board}>
      <div className="quick-start">
        {/* La partida local que se dejó a medias: se sigue donde estaba. */}
        {resume && saved && (
          <button className="big quick-play resume" onClick={resume} title={saved.G.players.map((p) => p.name).join(', ')}>
            ⏯ {t('resumeGame')}
            <small>{t('resumeDetail', { players: saved.G.players.map((p) => p.name).join(', '), board: getBoard(saved.G.board).title })}</small>
          </button>
        )}
        <button className={`big quick-play${resume ? ' secondary' : ''}`} onClick={quickPlay}>▶ {t('playNow')}</button>
        <FirstTime onRules={() => setShowRules(true)} />
      </div>
      <WebNow />
      <div className="menu-cards">
        <section className="panel landing-card">
          <h2>🎲 {t('localGame')}</h2>
          <p>{t('localDesc')}</p>
          <LocalNow />
          {seats.map((s, i) => (
            <div className="row" key={i}>
              <ColorPicker value={s.color} swap onPick={(c) => pickColor(i, c)}
                holder={(c) => { const j = seats.findIndex((x) => x.color === c); return j >= 0 && j !== i ? seats[j].name : null; }} />
              <input value={s.name} maxLength={NAME_MAX} onChange={(e) => set(i, { name: e.target.value })} aria-label={t('playerN', { n: i + 1 })} />
              <button className={`bot-toggle${s.level ? ' on' : ''}`} title={s.level ? t('botSeat') : t('humanSeat')}
                onClick={() => set(i, s.level ? { level: null, name: freeName() } : { level: 'normal', name: botName(names, lang) })}>
                {s.level ? '🤖' : '🙂'}
              </button>
              {s.level && <AiLevelButton level={s.level} onChange={(level) => set(i, { level })} />}
              {seats.length > MIN_PLAYERS && (
                <button className="icon-btn" onClick={() => setSeats(seats.filter((_, k) => k !== i))} aria-label={t('removePlayer')} title={t('removePlayer')}>
                  <Icon name="close" size={16} />
                </button>
              )}
            </div>
          ))}
          {seats.length < MAX_PLAYERS && (
            <div className="row add-row">
              <button onClick={() => setSeats([...seats, { name: freeName(), level: null, color: freeColor(seats.map((s) => s.color)) }])}>+ {t('addPlayer')}</button>
              <button onClick={() => setSeats([...seats, { name: botName(names, lang), level: 'normal', color: freeColor(seats.map((s) => s.color)) }])}>+ {t('addBot')} 🤖</button>
            </div>
          )}
          <button className="big" disabled={!valid} onClick={() => start(seats)}>{t('startShort')}</button>
        </section>
        <OnlineCard net={net} />
      </div>
      <div className="landing-more">
        <button onClick={() => setHistory(true)}>📊 {phrase(lang, 'Historial y estadísticas', 'History and stats')}</button>
      </div>
      {history && <HistoryModal onClose={() => setHistory(false)} />}
      {showRules && <RulesModal onClose={() => setShowRules(false)} />}
    </LandingShell>
  );
}

function OnlineCard({ net }: { net: Net }) {
  const { t } = useLang();
  const [name, setName] = useState(savedName());
  const [code, setCode] = useState(() => new URLSearchParams(location.search).get('sala')?.toUpperCase() ?? '');
  const [rooms, setRooms] = useState<OpenRoom[]>([]);
  useEffect(() => {
    let alive = true;
    const load = () => fetch('/api/rooms', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : [])).then((x) => alive && setRooms(Array.isArray(x) ? x.filter((r: OpenRoom) => isBoardId(r.board)) : [])).catch(() => {});
    load();
    const id = setInterval(load, 5000);
    return () => { alive = false; clearInterval(id); };
  }, []);
  const n = name.trim();
  const remember = () => saveName(n);
  const join = (room: string) => { remember(); net.join(room, n); };
  /** «Jugar online ya»: a la sala abierta con más gente; si no hay ninguna, se crea. */
  const playNow = () => {
    const best = [...rooms].sort((a, b) => b.players - a.players)[0];
    if (best) join(best.room);
    else { remember(); net.create(n); }
  };
  return (
    <section className="panel landing-card">
      <h2>🌐 {t('onlineGame')}</h2>
      <p>{t('onlineDesc')}</p>
      <div className="row">
        <input placeholder={t('yourName')} maxLength={NAME_MAX} value={name} onChange={(e) => setName(e.target.value)} aria-label={t('yourName')} />
      </div>
      <OnlineNow />
      <span className="section-title">{t('openRooms')}</span>
      <div className="open-rooms">
        {rooms.length === 0 && <p><i>{t('noRooms')}</i></p>}
        {rooms.map((r) => (
          <div className="open-room" key={r.room}>
            <b>{r.room}</b>
            <span className="muted">{t('roomOf', { who: r.host })} · {getBoard(r.board).title}</span>
            <span className="muted">👥 {r.players}/{MAX_PLAYERS}</span>
            <button className="join" disabled={!n} onClick={() => join(r.room)}>{t('joinRoom')} →</button>
          </div>
        ))}
      </div>
      <div className="row code-row">
        <input placeholder={t('roomCode')} maxLength={4} value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} aria-label={t('roomCode')} />
        <button disabled={!n || code.length !== 4} onClick={() => join(code)}>{t('joinRoom')}</button>
      </div>
      <div className="online-actions">
        <button className="big" disabled={!n} onClick={playNow}>⚡ {t('playOnlineNow')}</button>
        <button className="big secondary" disabled={!n} onClick={() => { remember(); net.create(n); }}>{t('createRoom')}</button>
      </div>
    </section>
  );
}

/** Sala de espera online: el código como título, jugadores a un lado y tablero y reglas al otro. */
export function OnlineLobby({ net, voice }: { net: Net; voice: VoiceUi | null }) {
  const { t, lang } = useLang();
  const [copied, setCopied] = useState(false);
  const [showRules, setShowRules] = useState(false);
  const { room, you } = net.online!;
  const host = you === room.host;
  const link = `${location.origin}/?sala=${room.code}`;
  const taken = (c: number, i: number) => { const j = room.seats.findIndex((s) => s.color === c); return j >= 0 && j !== i ? room.seats[j].name : null; };
  return (
    <LandingShell compact board={room.board} kicker={t('room')} title={room.code} sub={t('lobbySub')}>
      <div className="lobby-layout">
        <section className="panel landing-card lobby-card">
          <div className="lobby-head">
            <h2>👥 {t('players')} <small>{room.seats.length}/{MAX_PLAYERS}</small></h2>
            <VoiceButton voice={voice} />
            {/* (Sin portapapeles, p. ej. por http en la red de casa: el enlace, para copiarlo a mano.) */}
            <button onClick={() => (navigator.clipboard ? navigator.clipboard.writeText(link).then(() => setCopied(true), () => prompt(t('shareLink'), link)) : prompt(t('shareLink'), link))}>🔗 {copied ? t('copied') : t('shareLink')}</button>
          </div>
          {room.seats.map((s, i) => (
            <div className={`row${s.online || s.level ? '' : ' offline'}`} key={i}>
              <ColorPicker value={s.color} holder={(c) => taken(c, i)}
                onPick={i === you || (host && s.level) ? (color) => net.send({ t: 'color', color, seat: i }) : undefined} />
              <b style={{ color: inkOf(s.color) }}>{botNameIn(s.name, lang)}</b>
              {!s.level && <MicBadge voice={voice} player={i} me={you} color={PLAYER_COLORS[s.color]} />}
              {i === you && <small className="you">{t('youTag')}</small>}
              {i === room.host && <span className="chip">{t('host')}</span>}
              {!s.online && !s.level && <span className="chip">{t('offline')}</span>}
              {s.level && <AiLevelButton level={s.level} onChange={host ? (level) => net.send({ t: 'botLevel', seat: i, level }) : undefined} />}
              {host && s.level && (
                <button className="icon-btn" style={{ marginLeft: 'auto' }} onClick={() => net.send({ t: 'removeBot', seat: i })} aria-label={t('removePlayer')} title={t('removePlayer')}>
                  <Icon name="close" size={16} />
                </button>
              )}
            </div>
          ))}
          {host && room.seats.length < MAX_PLAYERS && (
            <div className="row add-row">
              <button onClick={() => net.send({ t: 'addBot' })}>+ {t('addBot')} 🤖</button>
            </div>
          )}
          <div className="lobby-chat">
            <ChatPanel chat={{ messages: net.chat, send: net.sendChat, muted: net.muted, mute: net.toggleMute }} players={room.seats.map((x) => ({ name: x.name, color: PLAYER_COLORS[x.color] }))} me={you} />
          </div>
        </section>
        <section className="panel landing-card lobby-card">
          {/* Siempre con las reglas oficiales: aquí solo se pueden leer. */}
          <h2>📖 {t('rules')}</h2>
          <button onClick={() => setShowRules(true)}>{t('seeRules')}</button>
          <div className="lobby-actions">
            {host ? (
              <button className="big" disabled={room.seats.length < MIN_PLAYERS} onClick={() => net.send({ t: 'start' })}>{t('startShort')}</button>
            ) : (
              <p>{t('waitHost', { name: room.seats[room.host].name })}</p>
            )}
            {host && room.seats.length < MIN_PLAYERS && <p>{t('needPlayers', { n: MIN_PLAYERS })}</p>}
            <button onClick={net.leave}>{t('leave')}</button>
          </div>
        </section>
      </div>
      {showRules && <RulesModal onClose={() => setShowRules(false)} />}
    </LandingShell>
  );
}

/** Color de un jugador para escribir sobre fondo claro (el amarillo, más oscuro), como en Hotel. */
export const ink = (color: string) => (color.toLowerCase() === '#e8b417' ? '#946f00' : `color-mix(in srgb, ${color} 82%, black)`);
const inkOf = (c: number) => ink(PLAYER_COLORS[c]);

/** Las reglas en español e inglés; los demás idiomas, de sus tablas (por el texto en español). */
