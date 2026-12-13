import { useEffect, useState } from 'react';
import { decide, pendingActor, type Seats } from './engine/ai';
import { timeline } from './engine/anim';
import { ghostMs } from './engine/ghostPlan';
import { DEFAULT_RULES, apply, newGame, type GameState } from './engine/engine';
import { errorText } from './ui/format';
import { GameScreen } from './ui/GameScreen';
import { getBoard } from './boards';
import { useLang } from './ui/i18n';
import { Home, OnlineLobby } from './ui/Landing';
import { useOnline } from './ui/net';
import { speedK } from './ui/timing';
import { useVoice } from './ui/useVoice';
import { clearGame, loadGame, saveGame, type SavedGame } from './ui/savedGame';
import { countLocalGame, setPresenceMode } from './ui/presence';
import { ConfirmHost, ask } from './ui/Confirm';

type Screen = { s: 'home' } | { s: 'localGame'; G: GameState; bots: Seats };

/** Lo que «piensa» una IA antes de jugar (tras esperar a que acabe la animación). */
const thinkMs = () => (500 + Math.random() * 500) * speedK();

export default function App() {
  const { t, lang } = useLang();
  const [screen, setScreen] = useState<Screen>({ s: 'home' });
  /** Cuántas revanchas locales: la pantalla de juego empieza de cero en cada una (reloj incluido). */
  const [round, setRound] = useState(0);
  // La partida local que se dejó a medias (en este navegador), para continuarla.
  const [saved, setSaved] = useState<SavedGame | null>(loadGame);
  useEffect(() => {
    if (screen.s !== 'localGame') return;
    saveGame(screen.G, screen.bots);
    setSaved(loadGame());
  }, [screen]);
  const [toast, setToast] = useState<string | null>(null);
  const showError = (code: string) => setToast(errorText(code, lang));
  const net = useOnline(showError);
  const voice = useVoice(net);
  // Para el contador de gente de la portada: en qué pantalla está esta pestaña.
  const localOver = screen.s === 'localGame' && screen.G.phase.t === 'over';
  const where = net.online ? 'online' : screen.s === 'localGame' && !localOver ? 'local' : 'menu';
  useEffect(() => setPresenceMode(where), [where]);

  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(id);
  }, [toast]);

  // Solo en desarrollo: window.__solares da acceso a la partida local para preparar situaciones.
  useEffect(() => {
    if (!import.meta.env.DEV || screen.s !== 'localGame') return;
    const w = window as unknown as { __solares?: object };
    w.__solares = { G: screen.G, B: getBoard(screen.G.board), set: (G: GameState) => setScreen({ ...screen, G }) };
  }, [screen]);

  // Partida local: cuando le toca a una IA, juega cuando acaba de verse la jugada anterior.
  useEffect(() => {
    if (screen.s !== 'localGame') return;
    const { G, bots } = screen;
    const who = pendingActor(G);
    if (who === null || !bots[who]) return;
    const id = setTimeout(() => {
      const r = apply(G, who, decide(G, who, Math.random, bots), Math.random);
      if (r.ok) setScreen({ s: 'localGame', G: r.state, bots });
      else console.error('IA', r.error);
      // (Las jugadas de las IA se ven hacer con su puntero: hay que esperarlo también.)
    }, ((G.last && bots[G.last.by] ? ghostMs(G) : 0) + timeline(G.fx ?? []).total) * speedK() + thinkMs());
    return () => clearTimeout(id);
  }, [screen]);

  let body;
  if (net.online?.state) {
    const { room, you, state } = net.online;
    body = (
      <GameScreen
        G={state}
        ctl={{
          me: you,
          // (A quien sustituye la IA, también la mueve ella: aquí nadie pulsa por él.)
          bots: room.seats.map((s) => s.level ?? (s.away ? 'normal' : null)),
          away: room.seats.map((s) => !!s.away),
          back: () => net.send({ t: 'back' }),
          act: (_, a) => net.act(a),
          leave: () => {
            if (state.phase.t !== 'over' && !state.players[you]?.out) ask(t('leaveOnlineConfirm'), net.leave, { danger: true });
            else net.leave();
          },
          quit: net.leave,
          label: <>{t('room')} <b>{room.code}</b></>,
          again: you === net.online!.room.host ? () => net.send({ t: 'rematch' }) : undefined,
          chat: { messages: net.chat, send: net.sendChat, react: net.react, muted: net.muted, mute: net.toggleMute },
          voice,
          reactions: net.reactions.filter((r) => !net.muted.includes(room.seats[r.from]?.name ?? '')),
        }}
      />
    );
  } else if (net.online) body = <OnlineLobby net={net} voice={voice} />;
  else if (screen.s === 'home') body = <Home net={net} onLocal={(G, bots) => { setScreen({ s: 'localGame', G, bots }); countLocalGame(); }}
    resume={saved ? () => setScreen({ s: 'localGame', G: saved.G, bots: saved.bots }) : undefined} saved={saved} />;
  else {
    const { G, bots } = screen;
    body = (
      <GameScreen
        key={round}
        G={G}
        ctl={{
          me: null,
          bots,
          act: (actor, a) => {
            const r = apply(G, actor, a, Math.random);
            if (r.ok) setScreen({ s: 'localGame', G: r.state, bots });
            else showError(r.error);
          },
          leave: () => setScreen({ s: 'home' }),
          quit: () => { clearGame(); setSaved(null); setScreen({ s: 'home' }); },
          label: t('localGame'),
          again: () => {
            countLocalGame();
            setRound((n) => n + 1);
            setScreen({ s: 'localGame', bots, G: newGame(G.board, G.players.map((p) => ({ name: p.name, color: p.color })), DEFAULT_RULES, Math.random) });
          },
        }}
      />
    );
  }

  return (
    <>
      {body}
      <ConfirmHost />
      <div className="toast-layer" role="status" aria-live="polite">
        {toast && <div className="toast" onClick={() => setToast(null)}>{toast}</div>}
      </div>
    </>
  );
}
