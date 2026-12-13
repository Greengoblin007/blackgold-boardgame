// Pantalla de partida, como en Hotel: el tablero a la izquierda a toda la altura y, a la derecha,
// la barra (menú, sala, abandonar, reglas, sonido), el panel del turno teñido del color de quien
// juega (dados a la izquierda, acciones a la derecha), las fichas de los jugadores y el registro.

import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { getBoard } from '../boards';
import type { Board } from '../boards/types';
import type { Seats } from '../engine/ai';
import {
  PLAYER_COLORS, actorToMove, houseCost, isRent, isOwnable, mortgageValue, netWorth, ownedBy, tradeTime, unmortgageCost,
  whyNotBuild, whyNotMortgage, whyNotSell, whyNotTrade, whyNotUnmortgage, type Action, type GameState, type Offer,
} from '../engine/engine';
import { AI_ICON } from './AiLevel';
import { AudioControls } from './AudioControls';
import type { Notes } from '../engine/wallet';
import type { Payee } from '../engine/engine';
import { Banknotes, Fan, Note } from './Banknotes';
import { PayTray, useGhostPay, type PayKind, type PayRequest } from './PayTray';
import { useByHand } from './playMode';
import { GameSummary } from './Summary';
import { botNameIn } from '../engine/botNames';
import { TipBubble } from './Tips';
import { PHONE_PORTRAIT, useMedia } from './useMedia';
import { PlacePiece, type Placing } from './PlacePiece';
import { HotelIcon, HouseIcon } from './Buildings';
import { CardReveals, Decks, deckColor } from './Cards';
import { ChatPanel, type ChatUi } from './ChatPanel';
import { BoardView } from './BoardView';
import { Dice3D } from './Dice3D';
import { CountUp, MoneyFlights, Stamps } from './Effects';
import { errorText, logLine, money } from './format';
import { Icon } from './Icon';
import { useLang, type Key, type Lang } from './i18n';
import { CenterBrand, LandingBg, RulesModal, ink } from './Landing';
import { useAnimation, type Pickup } from './useAnimation';
import { recordGame } from './history';
import { useDialog } from './useDialog';
import type { Reaction } from './net';
import { ReactionLayer } from './Reactions';
import type { VoiceUi } from './useVoice';
import { MicBadge, VoiceButton, VoiceWave } from './VoiceControls';
import { Named } from './Named';
import { cursorCss, ghostCollect, GhostLayer, OwnCursor, useGhostReplay, useGhostRunner } from './Ghost';
import { ask } from './Confirm';

/** Quién controla la pantalla: online, un asiento; en local (me = null), todos por turnos. */
export interface Control {
  me: number | null;
  /** Asientos que juega la IA, con su nivel (nadie pulsa por ellos). */
  bots: Seats;
  act: (actor: number, a: Action) => void;
  /** Volver al menú (local) o salir de la sala (online). */
  leave: () => void;
  /** Abandonar de verdad: en local la partida se termina y deja de estar guardada; online, la IA
   *  se queda tu asiento y vuelves al menú. */
  quit?: () => void;
  /** Lo que se lee en la barra: «Partida local» o «Sala ABCD». */
  label: ReactNode;
  /** Tras la partida: revancha (local, u online si eres el anfitrión). */
  again?: () => void;
  /** Online: chat de texto y de voz de la sala. */
  chat?: ChatUi;
  voice?: VoiceUi | null;
  /** Online: reacciones con emoji (sin las de quien está silenciado). */
  reactions?: Reaction[];
  /** Online: personas a las que sustituye la IA (desconectadas o sin jugar), como en Hotel. */
  away?: boolean[];
  /** «He vuelto»: recuperar tu asiento si la IA te está sustituyendo. */
  back?: () => void;
}

/** Lo que cuesta una jugada a quien la hace y a quién se paga (para la bandeja); null si nada. */
function costOf(G: GameState, B: Board, actor: number, a: Action): { amount: number; to: Payee; kind: PayKind } | null {
  const fine: Payee = G.rules.freeParkingPot ? 'pot' : null;
  switch (a.t) {
    case 'buy':
      return G.phase.t === 'buy' ? { amount: B.squares[G.phase.sq].price!, to: null, kind: 'buy' } : null;
    case 'build':
      return whyNotBuild(G, B, actor, a.sq) ? null : { amount: houseCost(B, a.sq), to: null, kind: 'build' };
    case 'unmortgage':
      return whyNotUnmortgage(G, B, actor, a.sq) ? null : { amount: unmortgageCost(B, a.sq), to: null, kind: 'unmortgage' };
    case 'payJail':
      return G.players[actor].cash >= B.layout.jailFine ? { amount: B.layout.jailFine, to: fine, kind: 'jail' } : null;
    case 'payDebt': {
      if (G.phase.t !== 'debt' || G.phase.debts[0].items.length !== 1) return null;
      const it = G.phase.debts[0].items[0];
      return G.players[actor].cash >= it.amount ? { amount: it.amount, to: it.to, kind: typeof it.to === 'number' ? 'rent' : 'pay' } : null;
    }
    default:
      return null;
  }
}

/** ¿Puede esta pantalla jugar por `p`? */
const controls = (ctl: Control, p: number | null) => p !== null && !ctl.bots[p] && (ctl.me === null || ctl.me === p);
/** ¿Juega `p` desde otro sitio (otra persona online o una IA)? Su jugada se ve hacer con su puntero. */
const remoteOf = (ctl: Control) => (p: number) => (ctl.me === null ? !!ctl.bots[p] : p !== ctl.me);
/** La partida con los nombres de las IA en `lang` (la misma si no cambia ninguno). */
function withBotNames(G: GameState, lang: Lang): GameState {
  const names = G.players.map((p) => botNameIn(p.name, lang));
  return names.every((n, i) => n === G.players[i].name) ? G : { ...G, players: G.players.map((p, i) => ({ ...p, name: names[i] })) };
}
const colorOf = (G: GameState, p: number) => PLAYER_COLORS[G.players[p].color];
const pcStyle = (c: string) => ({ '--pc': c, '--pc-ink': ink(c) }) as React.CSSProperties;

export function GameScreen({ G: incoming, ctl: outer }: { G: GameState; ctl: Control }) {
  // Modo pausado (como en Hotel): lo que se paga, se paga eligiendo los billetes en la bandeja.
  const handPay = useByHand();
  const [payReq, setPayReq] = useState<PayRequest | null>(null);
  // La de un rival, mientras su puntero entrega los billetes.
  const ghostPay = useGhostPay();
  // La casa o el hotel recién construido, por colocar en su calle (modo pausado).
  const [placing, setPlacing] = useState<Placing | null>(null);
  const ctl = outer;
  // Las jugadas de los rivales (otra persona online o una IA) se ven hacer con su puntero antes
  // de llegar: hasta entonces se pinta lo de antes (como en Hotel).
  const replay = useGhostReplay(incoming, remoteOf(ctl));
  const state = replay.shown;
  // Modo pausado: lo que te da la banca espera en ella a que lo recojas (solo a quien juega aquí).
  const handPick = useByHand();
  // (Y lo de los rivales, la IA sobre todo: su puntero va a recogerlo, como en Hotel.)
  const anim = useAnimation(state, ctl.me, ctl.bots, (p) => remoteOf(ctl)(p) || (handPick && !ctl.bots[p] && (ctl.me === null || ctl.me === p)));
  /** Lo que aún espera en la banca para cada jugador. */
  const waiting = (i: number) => anim.pickups.filter((c) => c.p === i);
  useGhostRunner(replay, anim.busy, getBoard(state.board).currency.scale);
  // Lo que se pinta: mientras ruedan los dados y avanzan las fichas, el estado anterior.
  const { t, lang } = useLang();
  // (Los nombres de las IA, en el idioma de quien mira: Chispa, Sparky, Étincelle…)
  const G0 = anim.view;
  const G = useMemo(() => withBotNames(G0, lang), [G0, lang]);
  const B = getBoard(G.board);
  const players = G.players.map((q, i) => ({ name: q.name, color: colorOf(G, i) }));
  /** Abre la bandeja para pagar `amount` a `to` (jugador o null = la banca) y luego `then(notes)`. */
  const openTray = (payer: number, kind: PayKind, amount: number, to: Payee, then: (notes: Notes) => void, cancelable: boolean) => {
    // Para pagar, lo que te esperaba en la banca ya te lo llevas (son billetes con los que pagar).
    waiting(payer).forEach((c) => anim.collect(c.id));
    setPayReq({
      key: `${state.seq}-${kind}-${payer}`, kind, amount, wallet: state.players[payer].notes, players, color: colorOf(state, payer),
      to: typeof to === 'number' ? state.players[to].name : to === 'pot' ? t('potTitle') : null,
      pay: (notes) => { setPayReq(null); then(notes); },
      cancel: cancelable ? () => setPayReq(null) : undefined,
    });
  };
  // Las jugadas de esta pantalla pasan por aquí: en modo pausado, las que cuestan dinero abren
  // antes la bandeja de billetes, y al tirar se pide pagar a mano lo que toque al caer.
  const hctl: Control = {
    ...outer,
    act: (actor, a) => {
      if (!handPay || outer.bots[actor]) return outer.act(actor, a);
      if (a.t === 'roll' || a.t === 'draw') return outer.act(actor, { ...a, holdPay: true });
      const cost = costOf(state, B, actor, a);
      if (!cost) return outer.act(actor, a);
      openTray(actor, cost.kind, cost.amount, cost.to, (notes) => {
        outer.act(actor, { ...a, notes } as Action);
        // Lo construido sale de la banca y lo colocas tú (la ficha de la calle se cierra para verla).
        // (Solo si se puede: si no, la pieza volaba a un país que no cambia.)
        if (a.t === 'build' && !whyNotBuild(state, B, actor, a.sq)) {
          const hotel = state.holdings[a.sq].houses === 4;
          setSel(null);
          setPlacing({ key: `${state.seq}-${a.sq}`, sq: a.sq, hotel, label: t(hotel ? 'placeHotel' : 'placeHouse', { sq: B.squares[a.sq].name }) });
        }
      }, true);
    },
  };
  // Pagos pendientes de esta pantalla: pagar al caer (fase «pay») y devolver un cambio (fase
  // «change»). En modo pausado, con la bandeja; en dinámico, al momento.
  // (Y lo que te pide una tarjeta de «cada jugador te paga»: una deuda que sí puedes pagar.)
  const ph0 = state.phase;
  const due = anim.busy ? null
    : ph0.t === 'pay' && controls(outer, ph0.debt.debtor) ? ph0
    : ph0.t === 'change' && controls(outer, ph0.by) ? ph0
    : ph0.t === 'debt' && ph0.debts[0].asked && controls(outer, ph0.debts[0].debtor) && state.players[ph0.debts[0].debtor].cash >= ph0.debts[0].items[0].amount ? ph0
    : null;
  const openDue = () => {
    if (!due) return;
    if (due.t === 'debt') {
      const d = due.debts[0];
      if (!handPay) return outer.act(d.debtor, { t: 'payDebt' });
      openTray(d.debtor, 'pay', d.items[0].amount, d.items[0].to, (notes) => outer.act(d.debtor, { t: 'payDebt', notes }), false);
    } else if (due.t === 'change') {
      if (!handPay) return outer.act(due.by, { t: 'giveChange' });
      openTray(due.by, 'change', due.amount, due.to, (notes) => outer.act(due.by, { t: 'giveChange', notes }), false);
    } else {
      const it = due.debt.items[0];
      if (!handPay) return outer.act(due.debt.debtor, { t: 'pay' });
      openTray(due.debt.debtor, isRent(state, B, due.debt.debtor, it.to) ? 'rent' : 'pay', it.amount, it.to, (notes) => outer.act(due.debt.debtor, { t: 'pay', notes }), false);
    }
  };
  // Tarjeta por robar (modo pausado): se pulsa su mazo. Si cambias a dinámico entretanto, se roba sola.
  const drawer = !anim.busy && state.phase.t === 'draw' && controls(outer, state.turn) ? state.turn : null;
  const draw = drawer !== null ? () => hctl.act(drawer, { t: 'draw' }) : undefined;
  useEffect(() => {
    if (drawer !== null && !handPay) outer.act(drawer, { t: 'draw' });
  }, [drawer !== null ? state.seq : null, handPay]); // eslint-disable-line react-hooks/exhaustive-deps
  // Si la partida sigue entretanto (online, la IA te sustituye…), lo que ibas a pagar ya no vale.
  useEffect(() => setPayReq((r) => (r?.cancel ? null : r)), [state.seq]);
  useEffect(() => {
    if (!due) return setPayReq((r) => (r && !r.cancel ? null : r));
    openDue();
  }, [due ? `${state.seq}-${due.t}` : null, handPay]); // eslint-disable-line react-hooks/exhaustive-deps
  const [sel, setSel] = useState<number | null>(null);
  // «Construir»: los países donde puedes perforar ahora, resaltados en el tablero hasta que
  // abras uno (o vuelvas a pulsar el botón).
  const [picking, setPicking] = useState(false);
  const buildable = controls(ctl, G.turn) && (G.phase.t === 'roll' || G.phase.t === 'end') && !G.trade
    ? G.holdings.map((_, i) => i).filter((i) => !whyNotBuild(G, B, G.turn, i)) : [];
  useEffect(() => { if (!buildable.length) setPicking(false); }, [buildable.length]);
  // Al terminar, la partida se apunta en el historial de este navegador (como en Hotel).
  const over = state.phase.t === 'over';
  useEffect(() => { if (over) recordGame(state, ctl.me === null ? 'local' : 'online', ctl.bots); }, [over]); // eslint-disable-line react-hooks/exhaustive-deps
  const [trading, setTrading] = useState(false);
  const [rules, setRules] = useState(false);
  // El panel del turno lleva el color de quien tiene que decidir (la respuesta a un trato, antes).
  const actor = G.phase.t === 'over' ? G.winner ?? G.turn : G.trade ? G.trade.to : actorToMove(G) ?? G.turn;
  const turnColor = colorOf(G, actor);
  // Tu puntero, de tu color y con tu nombre. En local, el de quien juega en esta pantalla (si solo
  // hay una persona, siempre el suyo; si hay varias, el de la que tiene el turno).
  const humans = G.players.map((_, i) => i).filter((i) => !ctl.bots[i]);
  const decider = G.trade ? G.trade.to : actorToMove(G);
  const mine = ctl.me !== null ? ctl.me : humans.length === 1 ? humans[0] : decider !== null && !ctl.bots[decider] ? decider : null;
  const myColor = mine !== null ? colorOf(G, mine) : null;
  const myCursor = useMemo(() => (myColor ? cursorCss(myColor) : null), [myColor]);
  // Te toca tirar: los dados giran, laten y se tiran pulsándolos o lanzándolos (como en Hotel).
  // (Como el botón: no con dinero del banco por recoger.)
  const owed = anim.pickups.filter((c) => c.p === G.turn).reduce((a, c) => a + c.amount, 0);
  const canRoll = !anim.busy && !G.trade && owed === 0 && (G.phase.t === 'roll' || G.phase.t === 'order') && controls(ctl, decider);
  const resign = () => {
    if (ctl.me === null) {
      ask(t('quitLocalConfirm'), ctl.quit ?? ctl.leave, { danger: true });
    } else ask(t('leaveOnlineConfirm'), ctl.quit ?? (() => ctl.act(ctl.me!, { t: 'resign' })), { danger: true });
  };

  // Móvil en vertical: la barra (reloj, reglas, sonido…) arriba del todo, como en Hotel.
  const headOnTop = useMedia(PHONE_PORTRAIT);
  const sideHead = (
    <div className="side-head">
      <div className="topbar">
        <button className="icon-btn" onClick={ctl.leave} title={ctl.me === null ? t('backToMenu') : t('leave')}>
          <Icon name="back" /><span className="long">{ctl.me === null ? t('menu') : t('leave')}</span>
        </button>
        <span>{ctl.label}</span>
        <VoiceButton voice={ctl.voice ?? null} />
        {G.phase.t !== 'over' && (ctl.me === null || !G.players[ctl.me]?.out) && (
          <button className="leave-btn" onClick={resign}><Icon name="exit" size={16} /><span className="long">{t('resign')}</span></button>
        )}
      </div>
      <GameClock />
      <button className="icon-btn" onClick={() => setRules(true)} title={t('rules')} aria-label={t('rules')}><Icon name="help" /></button>
      <AudioControls />
    </div>
  );

  return (
    <div className={`game${myCursor ? ' own-cursor' : ''}`} style={myCursor ? ({ '--my-cursor': myCursor.arrow, '--my-hand': myCursor.hand } as React.CSSProperties) : undefined}>
      <LandingBg board={G.board} />
      {headOnTop && <div className="top-head">{sideHead}</div>}
      <main className="board-col">
        <BoardView G={G} B={B} lang={lang} tokens={anim.tokens} hopMs={anim.hopMs} selected={sel} onSelect={(i) => { setPicking(false); setSel(i); }}
          placing={placing?.sq ?? null} highlight={picking ? buildable : undefined}>
          <CenterBrand title={B.title} />
          <Decks G={G} B={B} onDraw={draw} />
          <Bank G={G} B={B} pickups={anim.pickups} collect={anim.collect} auto={remoteOf(ctl)} />
          {G.phase.t === 'over' && !anim.busy && <GameSummary G={G} B={B} />}
        </BoardView>
      </main>
      <aside className="side">
        {!headOnTop && sideHead}
        {/* La IA te sustituye (no jugabas o te desconectaste): con un toque vuelves tú. */}
        {ctl.me !== null && ctl.away?.[ctl.me] && ctl.back && (
          <div className="away-banner" role="status">
            <span>🤖 {t('awayYou')}</span>
            <button className="big" onClick={ctl.back}>👋 {t('imBack')}</button>
          </div>
        )}
        {/* Primera partida: un consejo la primera vez que te pasa cada cosa. */}
        <TipBubble G={G} B={B} p={controls(ctl, decider) ? decider : mine} paying={!!payReq && payReq.kind !== 'change'}
          giving={payReq?.kind === 'change'} pickup={anim.pickups.length > 0} busy={anim.busy} />
        <div className="turn-box" style={{ '--turn-c': turnColor } as React.CSSProperties}>
          <div className="dice-panel">
            <Dice3D roll={anim.dice} onRoll={canRoll ? () => hctl.act(decider!, { t: 'roll' }) : undefined} label={t('roll')} />
            <SpaceTile G={G} B={B} dim={anim.busy} onOpen={setSel} />
          </div>
          <fieldset className="actions" disabled={anim.busy}>
            <ActionPanel G={G} B={B} ctl={hctl} onTrade={() => setTrading(true)} onPayNow={openDue}
              owed={owed}
              onBuild={() => setPicking((x) => !x)} picking={picking && buildable.length > 0} />
          </fieldset>
        </div>
        <div className="players" data-count={G.players.length}>
          {G.players.map((_, i) => (
            <PlayerCard key={i} G={G} B={B} p={i} ctl={ctl} onSquare={setSel} cash={G.players[i].cash + (G0 === state ? anim.held[i] ?? 0 : 0) - waiting(i).reduce((s, c) => s + c.amount, 0)}
              // Mientras le queda dinero por salir o por llegar, sus billetes de antes (como en Hotel).
              notes={G0 === state && anim.held[i] && anim.before ? anim.before.players[i].notes : minus(G.players[i].notes, waiting(i).map((c) => c.notes))} />
          ))}
        </div>
        {/* Online: el registro se queda con la mitad y el chat con la otra (como en Hotel). */}
        <div className={ctl.chat ? 'log-chat' : 'log-only'}>
          <div className="panel log" aria-label={t('log')}>
            {/* Lo último arriba; lo anterior, bajando con el scroll. */}
            {G.log.map((e, k) => ({ e, k })).reverse().map(({ e, k }) => (
              <div key={k} className={e.k === 'turn' ? 'turn-line' : ''}>{logLine(G, B, e, lang)}</div>
            ))}
          </div>
          {ctl.chat && <ChatPanel chat={ctl.chat} players={G.players.map((q, i) => ({ name: q.name, color: colorOf(G, i) }))} me={ctl.me} />}
        </div>
      </aside>
      {sel !== null && <SquareModal G={G} B={B} i={sel} ctl={hctl} onClose={() => setSel(null)} />}
      <PayTray req={payReq ?? ghostPay} B={B} />
      {placing && <PlacePiece key={placing.key} p={placing} done={() => setPlacing(null)} />}
      {trading && <TradeModal G={G} B={B} ctl={ctl} onClose={() => setTrading(false)} />}
      {rules && <RulesModal onClose={() => setRules(false)} />}
      <MoneyFlights flights={anim.flights} B={B} />
      <CardReveals shows={anim.cards} B={B} G={state} />
      <Stamps stamps={anim.stamps} G={withBotNames(state, lang)} me={ctl.me} />
      {ctl.reactions && <ReactionLayer reactions={ctl.reactions} />}
      <GhostLayer />
      {mine !== null && (
        <OwnCursor key={mine} color={myColor!} name={G.players[mine].name}
          waiting={!controls(ctl, decider) || G.phase.t === 'over' || anim.busy} out={G.players[mine].out} />
      )}
    </div>
  );
}

/**
 * La banca, en el centro del tablero: sus montones de billetes (tiene de todos, sin fin) y las
 * casas y hoteles que le quedan. Ahí van los pagos al banco y de ahí salen los cobros. Con la
 * regla del bote, el bote al lado, con lo que lleva.
 */
/** Unos billetes sin otros (los que aún esperan en la banca), sin bajar de cero. */
function minus(notes: Notes, out: Notes[]): Notes {
  if (!out.length) return notes;
  const r = { ...notes };
  for (const o of out) for (const d in o) r[d] = Math.max(0, (r[d] ?? 0) - o[d]);
  return r;
}

/** Dinero que te da la banca (modo pausado): brilla sobre ella hasta que lo recoges pulsándolo. */
function PickupFan({ c, G, B, collect, auto }: { c: Pickup; G: GameState; B: Board; collect: (id: number) => void; auto: boolean }) {
  const { t, lang } = useLang();
  const color = colorOf(G, c.p);
  // Los de un rival (la IA): su puntero viene a por ellos, como en Hotel. Si no puede (o tarda
  // demasiado), se recogen solos.
  useEffect(() => {
    if (!auto) return;
    let gone = false;
    const go = setTimeout(() => {
      void ghostCollect(c.p, color, G.players[c.p].name, `[data-pickup="${c.id}"]`).then((ok) => { if (!ok && !gone) collect(c.id); });
    }, 250);
    const failsafe = setTimeout(() => collect(c.id), 6000);
    return () => { gone = true; clearTimeout(go); clearTimeout(failsafe); };
  }, [c.id]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <button className={`pickup${c.flying ? ' gone' : ''}${auto ? ' theirs' : ''}`} data-pickup={c.id} style={{ '--pc': color, '--pc-ink': ink(color) } as React.CSSProperties}
      onPointerDown={auto ? undefined : (e) => { e.preventDefault(); collect(c.id); }} onClick={() => collect(c.id)}
      title={t('pickupHint', { pl: G.players[c.p].name })}>
      <Fan notes={c.notes} B={B} />
      <span className="pickup-tag">+{money(B, c.amount, lang)} · {t('pickup')}</span>
    </button>
  );
}

function Bank({ G, B, pickups = [], collect, auto = () => false }: { G: GameState; B: Board; pickups?: Pickup[]; collect?: (id: number) => void; auto?: (p: number) => boolean }) {
  const { t, lang } = useLang();
  // Todos los billetes de la edición, de mayor a menor (como los montones de los jugadores).
  const shown = [...B.layout.denominations].sort((a, b) => b - a);
  return (
    <div className="bank-row">
      <div className="bank" data-payee="bank" title={t('bank', { h: G.bank.houses, H: G.bank.hotels })}>
        <span className="bank-title">🏦 {t('bankTitle')}</span>
        <span className="bank-notes">
          {shown.map((d) => (
            <span key={d} className="pile">
              {[0, 1, 2].map((k) => <Note key={k} d={d} B={B} style={{ transform: `translate(${k * 5}%, ${-k * 9}%) rotate(${(k % 2 ? 1 : -1) * k * 2}deg)` }} />)}
            </span>
          ))}
        </span>
        <span className="bank-stock">
          <HouseIcon /> ×{G.bank.houses} <HotelIcon /> ×{G.bank.hotels}
        </span>
        {collect && pickups.length > 0 && (
          <span className="pickups">{pickups.map((c) => <PickupFan key={c.id} c={c} G={G} B={B} collect={collect} auto={auto(c.p)} />)}</span>
        )}
      </div>
      {G.rules.freeParkingPot && (
        <div className="bank pot" data-payee="pot">
          <span className="bank-title">🪙 {t('potTitle')}</span>
          <b>{money(B, G.pot, lang)}</b>
        </div>
      )}
    </div>
  );
}

/**
 * Bajo los dados, la casilla donde está quien tiene el turno (como en Hotel): su franja de color
 * (o su icono) y su nombre. Mientras ruedan los dados y avanza la ficha, vacía; al pulsarla, su ficha.
 */
function SpaceTile({ G, B, dim, onOpen }: { G: GameState; B: Board; dim: boolean; onOpen: (i: number) => void }) {
  const pl = G.players[G.turn];
  if (dim || !pl || G.phase.t === 'order' || G.phase.t === 'over') return <span className="space-tile empty" />;
  const i = pl.pos;
  const sq = B.squares[i];
  return (
    <button className="space-tile" key={i} onClick={() => onOpen(i)} title={sq.name}>
      {/* La banda del color de su región y, si es un país, su bandera; si no, el icono de la casilla. */}
      {sq.group ? <i className="st-band" style={{ background: B.groups[sq.group].color }} /> : <i className={`st-icon${sq.kind === 'start' ? ' flip' : ''}`}>{sq.kind === 'card' ? <span style={{ color: deckColor(B, sq.deck!) }}>?</span> : B.icons[sq.kind]}</i>}
      {sq.group && B.flags[sq.id] && <img className="st-flag" src={`/flags/${B.flags[sq.id]}.svg`} alt="" draggable={false} />}
      <span>{sq.name}</span>
    </button>
  );
}

/** Tiempo de partida desde que se abrió esta pantalla. */
function GameClock() {
  const [start] = useState(() => Date.now());
  const [now, setNow] = useState(start);
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  const s = Math.floor((now - start) / 1000);
  const mm = Math.floor(s / 60);
  const text = mm >= 60 ? `${Math.floor(mm / 60)}:${String(mm % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}` : `${mm}:${String(s % 60).padStart(2, '0')}`;
  return <span className="game-clock"><Icon name="clock" size={15} />{text}</span>;
}

/** `cash`: lo que se ve (con los billetes que aún vuelan sin sumar ni restar). */
function PlayerCard({ G, B, p, ctl, onSquare, cash, notes }: { G: GameState; B: Board; p: number; ctl: Control; onSquare: (i: number) => void; cash: number; notes: Notes }) {
  const { t, lang } = useLang();
  const pl = G.players[p];
  const c = colorOf(G, p);
  const level = ctl.bots[p];
  const owned = ownedBy(G, p);
  return (
    <div className={`player-card${p === G.turn && G.phase.t !== 'over' ? ' turn' : ''}${pl.out ? ' out' : ''}`} data-payee={p} style={pcStyle(c)}>
      <div className="player-head">
        <span className="token-badge" style={{ background: c }}>{pl.name[0]?.toUpperCase()}</span>
        <div className="player-name">
          <b style={{ color: ink(c) }}>
            {pl.name}
            {!level && <VoiceWave voice={ctl.voice ?? null} player={p} color={c} />}
            {!level && <MicBadge voice={ctl.voice ?? null} player={p} me={ctl.me} color={c} />}
          </b>
          <span>
            {ctl.me === p && <small className="you">{t('youTag')}</small>}
            {ctl.away?.[p] ? <small className="bot-tag">🤖 {t('awayTag')}</small>
              : level && <small className="bot-tag">🤖 {AI_ICON[level]} {t(`ai.${level}` as Key)}</small>}
            {pl.inJail && <small className="jail-chip">⛓ {t('inJailTag')}</small>}
            {pl.jailCards.length > 0 && <small className="jail-chip">🗝 ×{pl.jailCards.length}</small>}
          </span>
        </div>
        <span className="cash" style={{ color: ink(c) }} title={`${t('worth')}: ${money(B, netWorth(G, p), lang)}`}>
          {pl.out ? t('bankruptTag') : <CountUp value={cash} format={(n) => money(B, n, lang)} />}
        </span>
      </div>
      {!pl.out && <Banknotes notes={notes} B={B} />}
      <div className="deeds">
        {owned.length === 0 && !pl.out && <small className="no-land">{t('noProps')}</small>}
        {owned.map((i, k) => {
          const h = G.holdings[i];
          const sq = B.squares[i];
          const prevGroup = k > 0 ? B.squares[owned[k - 1]].group ?? B.squares[owned[k - 1]].kind : null;
          const color = sq.group ? B.groups[sq.group].color : sq.kind === 'transit' ? '#555' : '#9aa0a8';
          return (
            <button key={i} className={`deed${h.mortgaged ? ' mort' : ''}${h.houses === 5 ? ' hotel' : ''}${k > 0 && prevGroup !== (sq.group ?? sq.kind) ? ' gap' : ''}`}
              title={sq.name} onClick={() => onSquare(i)}>
              <i style={{ background: color }} />
              {/* Su bandera (o el icono de la ruta o la planta) y, en la esquina, cuántos pozos
                  tiene o su refinería. */}
              <span>
                {B.flags[sq.id] ? <img className="chip-flag" src={`/flags/${B.flags[sq.id]}.svg`} alt="" draggable={false} /> : B.icons[sq.kind] ?? ''}
                {h.houses > 0 && <em className="deed-bld">{h.houses === 5 ? '🏭' : h.houses}</em>}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function ActionPanel({ G, B, ctl, onTrade, onPayNow, owed = 0, onBuild, picking = false }: {
  G: GameState; B: Board; ctl: Control; onTrade: () => void; onPayNow: () => void; owed?: number; onBuild?: () => void; picking?: boolean;
}) {
  const { t, lang } = useLang();
  const m = (n: number) => money(B, n, lang);
  const ph = G.phase;
  const actor = actorToMove(G);
  const remote = remoteOf(ctl);
  // Del rival (otra persona online o una IA) se ve su panel tal cual, pero solo para mirar: sus
  // clics los hace su puntero y la jugada llega del servidor (o de la IA), como en Hotel.
  const spectate = actor !== null && !controls(ctl, actor) && remote(actor);
  const go = (a: Action) => !spectate && actor !== null && ctl.act(actor, a);
  const [bid, setBid] = useState(0);
  useEffect(() => {
    if (ph.t === 'auction') setBid(ph.high + Math.max(1, Math.round(B.squares[ph.sq].price! * 0.05)));
  }, [ph.t === 'auction' ? ph.high : -1]); // eslint-disable-line react-hooks/exhaustive-deps

  const head = (p: number, extra?: ReactNode) => (
    <h3>
      <span className="dot" style={{ background: colorOf(G, p) }} />
      <span style={{ color: ink(colorOf(G, p)) }}>{G.players[p].name}</span>
      {extra && <small>{extra}</small>}
      {spectate && <em className="spect-tag">{t('live')}</em>}
    </h3>
  );
  // Construir, a la vista (antes solo dentro de la ficha de cada país): sale solo si puedes, en
  // tu turno; al pulsarlo, brillan en el tablero los países donde puedes perforar.
  const canBuild = !spectate && actor === G.turn && (ph.t === 'roll' || ph.t === 'end') && controls(ctl, actor) && G.holdings.some((_, i) => !whyNotBuild(G, B, actor, i));
  const tradeLink = ph.t !== 'auction' && ph.t !== 'over' && !G.trade && (ctl.me === null || !G.players[ctl.me].out) && (
    <div className="links">
      <button onClick={onTrade}>🤝 {t('trade')}</button>
    </div>
  );
  // (Construir importa más que tirar o pasar: va encima y en grande.)
  const buildBtn = canBuild && onBuild && (
    <>
      <button className={`big build-cta${picking ? ' on' : ''}`} data-ghost="buildCta" aria-pressed={picking} onClick={onBuild}>🛢 {t('buildCta')}</button>
      {picking && <small className="build-pick">{t('buildPick')}</small>}
    </>
  );
  // Los mensajes que nombran a alguien, con cada nombre en el color de su ficha (como en Hotel).
  const players = G.players.map((q, i) => ({ name: q.name, color: colorOf(G, i) }));
  const N = (text: string) => <Named text={text} players={players} />;
  const lastEntry = [...G.log].reverse().find((x) => x.k !== 'turn' && x.k !== 'roll');
  const lastLine = lastEntry ? logLine(G, B, lastEntry, lang) : '';
  /** Lo último que ha pasado, en el color de quien lo ha hecho (sus otros nombres, en el suyo). */
  const lastBy = typeof lastEntry?.p?.pl === 'number' ? lastEntry.p.pl : null;
  const lastNode = <span style={lastBy !== null ? { color: ink(colorOf(G, lastBy)) } : undefined}>{N(lastLine)}</span>;

  if (ph.t === 'over') {
    const w = G.winner!;
    return (
      <div className="action-panel" style={pcStyle(colorOf(G, w))}>
        {head(w)}
        <p className="notice good">🏆 {N(t('winner', { pl: G.players[w].name }))}</p>
        <div className="primary">
          <div className="btn-row end-actions">
            {ctl.again && <button className="big" onClick={ctl.again}>🔁 {t('rematch')}</button>}
            <button className="big secondary" onClick={ctl.leave}>{ctl.me === null ? t('backToMenu') : t('leave')}</button>
          </div>
        </div>
      </div>
    );
  }

  if (G.trade) {
    const tr = G.trade;
    const describe = (o: Offer) => {
      const parts = o.squares.map((i) => B.squares[i].name);
      if (o.cash) parts.push(m(o.cash));
      if (o.jailCards) parts.push(t('jailCardN', { n: o.jailCards }));
      return parts.length ? parts.join(', ') : t('nothing');
    };
    return (
      <div className="action-panel" style={pcStyle(colorOf(G, tr.to))}>
        {head(tr.from, <>🤝 {N(t('offersTo', { to: G.players[tr.to].name }))}</>)}
        <p className="notice">
          {describe(tr.give)}
          <small>{t('inReturn')}</small>
          {describe(tr.get)}
        </p>
        <div className="primary">
          {controls(ctl, tr.to) || remote(tr.to) ? (
            <div className={`btn-row${controls(ctl, tr.to) ? '' : ' spectating'}`} {...(controls(ctl, tr.to) ? {} : { inert: '' })}>
              <button className="big" data-ghost="accept" onClick={() => controls(ctl, tr.to) && ctl.act(tr.to, { t: 'acceptTrade' })}>{t('accept')}</button>
              <button className="big secondary" data-ghost="reject" onClick={() => controls(ctl, tr.to) && ctl.act(tr.to, { t: 'rejectTrade' })}>{t('reject')}</button>
            </div>
          ) : (
            <p className="small">{N(t('waitingFor', { pl: G.players[tr.to].name }))}</p>
          )}
          {(controls(ctl, tr.from) || remote(tr.from)) && (
            <button data-ghost="cancelTrade" onClick={() => controls(ctl, tr.from) && ctl.act(tr.from, { t: 'cancelTrade' })}>{t('cancelOffer')}</button>
          )}
        </div>
      </div>
    );
  }

  const p = G.players[actor!];
  const style = pcStyle(colorOf(G, actor!));

  // Tirada inicial (como en Hotel): cada aspirante tira y empieza quien saque más.
  if (ph.t === 'order') {
    const mine = controls(ctl, actor) || spectate;
    return (
      <div className="action-panel" style={{ '--pc': colorOf(G, actor!) } as React.CSSProperties}>
        {head(actor!, `🎲 ${t('orderTitle')}`)}
        <p className="notice">
          {mine ? t('rollPrompt') : N(t('waitingFor', { pl: p.name }))}
          <small>{t('orderHint')}</small>
        </p>
        <div className="bidders" data-many={ph.contenders.length > 4 || undefined}>
          {ph.contenders.map((i) => (
            <span key={i} className={`bidder${i === actor ? ' now' : ''}`} style={pcStyle(colorOf(G, i))}>
              {G.players[i].name}{ph.rolls[i] !== null ? ` · ${ph.rolls[i]}` : ''}
            </span>
          ))}
        </div>
        <div className="primary">{mine && <button className="big" data-ghost="roll" onClick={() => go({ t: 'roll' })}>🎲 {t('roll')}</button>}</div>
      </div>
    );
  }

  if (!controls(ctl, actor) && !spectate) {
    return (
      <div className="action-panel waiting" style={{ '--pc': colorOf(G, actor!) } as React.CSSProperties}>
        {head(actor!, ctl.bots[actor!] ? `🤖 ${t('thinking')}` : undefined)}
        <p className="notice">
          {N(t('waitingFor', { pl: p.name }))}
          {ph.t === 'auction' && <small>{B.squares[ph.sq].name} · {ph.bidder === null ? t('noBids') : N(t('highBid', { m: m(ph.high), pl: G.players[ph.bidder].name }))}</small>}
          {ph.t === 'debt' && <small>{N(t('owes', { pl: p.name, m: m(ph.debts[0].items.reduce((s, x) => s + x.amount, 0)) }))}</small>}
          {(ph.t === 'roll' || ph.t === 'end') && lastLine && <small>{lastNode}</small>}
        </p>
        {tradeLink}
      </div>
    );
  }

  const panel = (() => {
  switch (ph.t) {
    case 'roll':
      return (
        <div className="action-panel" style={style}>
          {head(actor!, p.inJail ? `⛓ ${t('inJailTag')}` : G.again ? t('doublesAgain') : undefined)}
          <p className="notice">
            {p.inJail ? t('inJail') : t('rollPrompt')}
            <small>{t('manageHint')}</small>
          </p>
          <div className="primary">
            {p.inJail && (
              <div className="btn-row">
                <button className="big secondary" disabled={p.cash < B.layout.jailFine} data-ghost="payJail" onClick={() => go({ t: 'payJail' })}>{t('payJail', { m: m(B.layout.jailFine) })}</button>
                {p.jailCards.length > 0 && <button className="big secondary" data-ghost="jailCard" onClick={() => go({ t: 'useJailCard' })}>🗝 {t('useJailCard')}</button>}
              </div>
            )}
            {buildBtn}
            <button className="big" data-ghost="roll" disabled={owed > 0} onClick={() => go({ t: 'roll' })}>🎲 {t('roll')}</button>
            {owed > 0 && <small className="pickup-first">{t('pickupFirst', { m: m(owed) })}</small>}
            {tradeLink}
          </div>
        </div>
      );
    case 'buy': {
      const sq = B.squares[ph.sq];
      return (
        <div className="action-panel" style={style}>
          {head(actor!, t('landedOn'))}
          <div className="deed-mini">
            <span className="band" style={{ background: sq.group ? B.groups[sq.group].color : '#9aa0a8' }} />
            {B.flags[sq.id] && <img className="sq-flag" src={`/flags/${B.flags[sq.id]}.svg`} alt="" draggable={false} />}
            <b>{sq.name}</b>
            <span className="price">{m(sq.price!)}</span>
          </div>
          {/* (El dinero del banco por recoger aún no cuenta: como en tu ficha.) */}
          <p className="notice"><small>{t('buyHint', { m: m(p.cash - owed) })}</small></p>
          {owed > 0 && <small className="pickup-first">{t('pickupFirst', { m: m(owed) })}</small>}
          <div className="primary">
            <div className="btn-row">
              <button className="big" disabled={p.cash < sq.price! || owed > 0} data-ghost="buy" onClick={() => go({ t: 'buy' })}>{t('buyFor', { m: m(sq.price!) })}</button>
              <button className="big secondary" data-ghost="decline" onClick={() => go({ t: 'decline' })}>{G.rules.auctionOnDecline ? t('auctionIt') : t('dontBuy')}</button>
            </div>
          </div>
        </div>
      );
    }
    case 'auction': {
      const sq = B.squares[ph.sq];
      const scale = B.currency.scale;
      return (
        <div className="action-panel" style={style}>
          {head(actor!, `🔨 ${t('auction')}`)}
          <div className="deed-mini">
            <span className="band" style={{ background: sq.group ? B.groups[sq.group].color : '#9aa0a8' }} />
            {B.flags[sq.id] && <img className="sq-flag" src={`/flags/${B.flags[sq.id]}.svg`} alt="" draggable={false} />}
            <b>{sq.name}</b>
            <span className="price">{ph.bidder === null ? '—' : m(ph.high)}</span>
          </div>
          <div className="bidders" data-many={G.players.filter((q) => !q.out).length > 4 || undefined}>
            {G.players.map((q, i) => !q.out && (
              <span key={i} className={`bidder${i === actor ? ' now' : ''}${ph.order.includes(i) ? '' : ' out'}`} style={pcStyle(colorOf(G, i))}>
                {q.name}{ph.bidder === i ? ' ★' : ''}
              </span>
            ))}
          </div>
          <div className="bid-row">
            {/* Los importes se escriben como se ven (con la escala de la moneda); el motor cuenta sin ella. */}
            <input type="number" data-ghost="bid-input" step={scale} value={bid * scale} onChange={(e) => setBid(Math.floor(Number(e.target.value) / scale))} aria-label={t('auction')} />
            {[10, 50, 100].map((d) => <button key={d} onClick={() => setBid(Math.max(bid, ph.high) + d)}>+{m(d)}</button>)}
          </div>
          <div className="primary">
            <div className="btn-row">
              <button className="big" disabled={bid <= ph.high || bid > p.cash} data-ghost="bid" onClick={() => go({ t: 'bid', amount: bid })}>{t('bid', { m: m(bid) })}</button>
              <button className="big secondary" data-ghost="pass" onClick={() => go({ t: 'pass' })}>{t('withdraw')}</button>
            </div>
          </div>
        </div>
      );
    }
    case 'debt': {
      const total = ph.debts[0].items.reduce((s, x) => s + x.amount, 0);
      // Lo que pide una tarjeta («cada jugador te paga») y puede pagar: como un pago, sin quiebra.
      const it = ph.debts[0].items[0];
      if (ph.debts[0].asked && p.cash >= total && typeof it.to === 'number') {
        return (
          <div className="action-panel" style={style}>
            {head(actor!, `💶 ${t('payingTitle')}`)}
            <p className="notice">{N(t('payingTo', { pl: p.name, m: m(total), to: G.players[it.to].name }))}{!spectate && <small>{t('payingHint')}</small>}</p>
            <div className="primary"><button className="big" data-ghost="payDebt" onClick={() => go({ t: 'payDebt' })}>💶 {t('pay')}</button></div>
          </div>
        );
      }
      return (
        <div className="action-panel" style={style}>
          {head(actor!, `💸 ${t('debtTitle')}`)}
          <p className="notice bad">
            {t('youOweShort', { m: m(total) })}
            <small>{t('youOwe', { m: m(total) })}</small>
          </p>
          <div className="primary">
            <div className="btn-row">
              <button className="big" disabled={p.cash < total} data-ghost="payDebt" onClick={() => go({ t: 'payDebt' })}>{t('pay')}</button>
              <button className="big danger" data-ghost="bankrupt" disabled={p.cash >= total} onClick={() => go({ t: 'bankrupt' })}>{t('goBankrupt')}</button>
            </div>
          </div>
        </div>
      );
    }
    case 'pay': {
      // Pagar al caer, a mano: la bandeja de billetes está abierta (aquí, qué se paga y a quién).
      const it = ph.debt.items[0];
      const to = typeof it.to === 'number' ? G.players[it.to].name : it.to === 'pot' ? t('potTitle') : t('bankTitle');
      return (
        <div className="action-panel" style={style}>
          {head(actor!, `💶 ${t('payingTitle')}`)}
          <p className="notice">{N(t('payingTo', { pl: p.name, m: m(it.amount), to }))}{!spectate && <small>{t('payingHint')}</small>}</p>
          <div className="primary">{!spectate && <button className="big" onClick={onPayNow}>💶 {t('pay')}</button>}</div>
        </div>
      );
    }
    case 'draw':
      return (
        <div className="action-panel" style={style}>
          {head(actor!, `🃏 ${t('drawTitle')}`)}
          <p className="notice">{N(t('drawTo', { pl: p.name, deck: B.deckNames[ph.deck] }))}<small>{t('drawHint')}</small></p>
          <div className="primary">{!spectate && <button className="big" data-ghost="drawBtn" onClick={() => go({ t: 'draw' })}>🃏 {t('drawBtn')}</button>}</div>
        </div>
      );
    case 'change':
      return (
        <div className="action-panel" style={style}>
          {head(ph.by, `↩ ${t('changeTitle')}`)}
          <p className="notice">{N(t('changeTo', { pl: G.players[ph.by].name, m: m(ph.amount), to: G.players[ph.to].name }))}<small>{t('changeHint')}</small></p>
        </div>
      );
    case 'end':
      return (
        <div className="action-panel" style={style}>
          {head(actor!)}
          <p className="notice">
            {lastNode}
            <small>{t('manageHint')}</small>
          </p>
          <div className="primary">
            {buildBtn}
            <button className="big" data-ghost="end" disabled={owed > 0} onClick={() => go({ t: 'endTurn' })}>{t('endTurn')} ➜</button>
            {owed > 0 && <small className="pickup-first">{t('pickupFirst', { m: m(owed) })}</small>}
            {tradeLink}
          </div>
        </div>
      );
    default:
      return null;
  }
  })();
  // Online se negocia también en el turno de otro (como dicen las reglas): fuera de lo que solo se mira.
  const spectTrade = spectate && ctl.me !== null && !G.players[ctl.me].out && !G.trade && tradeTime(G) && (
    <div className="action-panel links"><button onClick={onTrade}>🤝 {t('trade')}</button></div>
  );
  return spectate ? <><div className="spectating" {...{ inert: '' }}>{panel}</div>{spectTrade}</> : panel;
}

function Modal({ title, onClose, children, wide = false, head, className = '' }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean; head?: ReactNode; className?: string }) {
  const { t } = useLang();
  const ref = useDialog<HTMLDivElement>(onClose);
  return (
    <div className="modal" onClick={onClose}>
      <div className={`modal-box${wide ? ' wide' : ''}${className ? ` ${className}` : ''}`} ref={ref} role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          {head ?? <h2>{title}</h2>}
          <button className="icon-btn modal-close" data-ghost="close" onClick={onClose} aria-label={t('close')} title={t('close')}><Icon name="close" /></button>
        </div>
        {children}
      </div>
    </div>
  );
}

/** Ficha de una casilla (como una escritura): alquileres, dueño y, si es tuya, construir o hipotecar. */
function SquareModal({ G, B, i, ctl, onClose }: { G: GameState; B: Board; i: number; ctl: Control; onClose: () => void }) {
  const { t, lang } = useLang();
  const m = (n: number) => money(B, n, lang);
  const sq = B.squares[i];
  const h = G.holdings[i];
  const owner = h.owner;
  const can = controls(ctl, owner);
  // El puntero de un rival abre su ficha y pulsa aquí: se ven sus botones, sin efecto.
  const spect = !can && owner !== null && remoteOf(ctl)(owner);
  const nTransit = B.squares.filter((s) => s.kind === 'transit').length;
  const band = sq.group ? B.groups[sq.group].color : null;
  const btn = (label: string, why: string | null, a: Action) => (
    <button data-ghost={a.t} disabled={!spect && why !== null} title={why && !spect ? errorText(why, lang) : ''} onClick={() => !spect && ctl.act(owner!, a)}>{label}</button>
  );
  // Como una carta de verdad: el marco y la cabecera, con el color de su región (o de su clase
  // de casilla), en degradado; dentro, papel crema con los alquileres; al pie, precio e hipoteca.
  const color = band ?? (sq.kind === 'card' ? deckColor(B, sq.deck!) : KIND_COLOR[sq.kind] ?? '#6b6f7a');
  const icon = sq.kind === 'card' ? '?' : B.icons[sq.kind];
  return (
    <Modal title={sq.name} onClose={onClose} head={<span />} className="deed-modal">
      <div className={`deed-card kind-${sq.kind}${isLight(color) ? ' light' : ''}${h.mortgaged ? ' is-mortgaged' : ''}`} style={{ '--c': color } as React.CSSProperties}>
        <div className="deed-inner">
          <div className="deed-head">
            {B.flags[sq.id]
              ? <img className="deed-flag" src={`/flags/${B.flags[sq.id]}.svg`} alt="" draggable={false} />
              : !band && icon && <span className={`deed-icon${sq.kind === 'start' ? ' flip' : ''}`} aria-hidden>{icon}</span>}
            <small>{t(`kind.${sq.kind}` as Key)}</small>
            <b>{sq.name}</b>
          </div>
          {isOwnable(B, i) ? (
            <>
              <table className="rents">
                <tbody>
                  {sq.kind === 'property' && (
                    <>
                      <tr className={h.houses === 0 ? 'now' : ''}><td>{t('rentBase')}</td><td>{m(sq.rent![0])}</td></tr>
                      {G.rules.doubleRentFullGroup && <tr><td>{t('rentGroup')}</td><td>{m(sq.rent![0] * 2)}</td></tr>}
                      {[1, 2, 3, 4].map((n) => (
                        <tr key={n} className={h.houses === n ? 'now' : ''}><td><span className="rent-label"><span className="rent-pieces" aria-hidden>{Array.from({ length: n }, (_, k) => <HouseIcon key={k} />)}</span>{t('rentHouses', { n })}</span></td><td>{m(sq.rent![n])}</td></tr>
                      ))}
                      <tr className={h.houses === 5 ? 'now' : ''}><td><span className="rent-label"><span className="rent-pieces" aria-hidden><HotelIcon /></span>{t('rentHotel')}</span></td><td>{m(sq.rent![5])}</td></tr>
                    </>
                  )}
                  {sq.kind === 'transit' && Array.from({ length: nTransit }, (_, n) => (
                    <tr key={n}><td>{t('rentTransit', { n: n + 1 })}</td><td>{m(sq.rent![n])}</td></tr>
                  ))}
                  {sq.kind === 'utility' && sq.diceMultiplier!.map((k, n) => (
                    <tr key={n}><td>{t('rentTransit', { n: n + 1 })}</td><td>🎲 × {k}</td></tr>
                  ))}
                </tbody>
              </table>
              <div className="deed-foot">
                <span><small>{t('price')}</small><b>{m(sq.price!)}</b></span>
                {sq.kind === 'property' && <span><small>{t('houseCostShort')}</small><b>{m(houseCost(B, i))}</b></span>}
                <span><small>{t('mortgageShort')}</small><b>{m(mortgageValue(B, i))}</b></span>
              </div>
              {h.mortgaged && <span className="deed-stamp" aria-hidden>{t('mortgaged')}</span>}
            </>
          ) : (
            <p className="deed-hint">
              {sq.kind === 'tax' ? t('taxAmount', { m: m(sq.amount!) }) : t(`kindHint.${sq.kind}` as Key)}
            </p>
          )}
        </div>
      </div>
      {isOwnable(B, i) && (
        <p className="deed-status">
          {owner === null ? t('noOwner') : <>{t('ownerLabel')} <b style={{ color: ink(colorOf(G, owner)) }}>{G.players[owner].name}</b></>}
          {h.mortgaged && ` · ${t('mortgaged')}`}
        </p>
      )}
      {(can || spect) && isOwnable(B, i) && (
        <div className={`deed-actions${spect ? ' spectating' : ''}`}>
          {sq.kind === 'property' && btn(t('build', { m: m(houseCost(B, i)) }), whyNotBuild(G, B, owner!, i), { t: 'build', sq: i })}
          {sq.kind === 'property' && btn(t('sell', { m: m(Math.floor(houseCost(B, i) / 2)) }), whyNotSell(G, B, owner!, i), { t: 'sell', sq: i })}
          {!h.mortgaged && btn(t('doMortgage', { m: m(mortgageValue(B, i)) }), whyNotMortgage(G, B, owner!, i), { t: 'mortgage', sq: i })}
          {h.mortgaged && btn(t('unmortgage', { m: m(unmortgageCost(B, i)) }), whyNotUnmortgage(G, B, owner!, i), { t: 'unmortgage', sq: i })}
        </div>
      )}
    </Modal>
  );
}

/** El color de la carta de las casillas que no son de una región. */
const KIND_COLOR: Partial<Record<string, string>> = {
  transit: '#1f6fb2', utility: '#5b6472', tax: '#8a2b1f', start: '#2f9e55', jail: '#b8572a', goToJail: '#b8572a', rest: '#16a2a6',
};
/** ¿Color claro (el amarillo de una región)? Entonces la cabecera lleva el texto oscuro. */
function isLight(hex: string) {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  return 0.299 * r + 0.587 * g + 0.114 * b > 170;
}

const EMPTY: Offer = { cash: 0, squares: [], jailCards: 0 };
/** Entre 0 y `max` (y 0 si no es un número). */
const clamp = (v: number, max: number) => (Number.isFinite(v) ? Math.min(max, Math.max(0, v)) : 0);

function TradeModal({ G, B, ctl, onClose }: { G: GameState; B: Board; ctl: Control; onClose: () => void }) {
  const { t, lang } = useLang();
  const from = ctl.me ?? G.turn;
  const others = G.players.map((_, i) => i).filter((i) => i !== from && !G.players[i].out);
  const [to, setTo] = useState(others[0]);
  const [give, setGive] = useState<Offer>(EMPTY);
  const [get, setGet] = useState<Offer>(EMPTY);
  const why = whyNotTrade(G, B, { from, to, give, get });
  const tradable = (p: number) => ownedBy(G, p).filter((i) => !(B.squares[i].group ? B.groupSquares[B.squares[i].group!] : [i]).some((j) => G.holdings[j].houses > 0));
  const scale = B.currency.scale;

  const side = (p: number, o: Offer, set: (o: Offer) => void) => (
    <div className="trade-side" style={pcStyle(colorOf(G, p))}>
      <h3>{t('youGive', { pl: G.players[p].name })}</h3>
      {tradable(p).length === 0 && <span className="small">{t('noProps')}</span>}
      {tradable(p).map((i) => (
        <label key={i}>
          <input type="checkbox" checked={o.squares.includes(i)}
            onChange={(e) => set({ ...o, squares: e.target.checked ? [...o.squares, i] : o.squares.filter((x) => x !== i) })} />
          <i className="swatch" style={{ background: B.squares[i].group ? B.groups[B.squares[i].group!].color : '#9aa0a8' }} />
          {B.squares[i].name}
        </label>
      ))}
      <label className="field">
        {t('money')} ({B.currency.symbol})
        <input type="number" min={0} max={G.players[p].cash * scale} step={scale} value={o.cash * scale}
          onChange={(e) => set({ ...o, cash: clamp(Math.floor(Number(e.target.value) / scale), G.players[p].cash) })} />
      </label>
      {G.players[p].jailCards.length > 0 && (
        <label className="field">
          🗝 {t('jailCards', { n: G.players[p].jailCards.length })}
          <input type="number" min={0} max={G.players[p].jailCards.length} value={o.jailCards} onChange={(e) => set({ ...o, jailCards: clamp(Math.floor(Number(e.target.value)), G.players[p].jailCards.length) })} />
        </label>
      )}
    </div>
  );

  return (
    <Modal title={t('trade')} onClose={onClose} wide head={<h2>🤝 {t('trade')}</h2>}>
      <label className="row">
        {t('tradeWith')}
        <select value={to} onChange={(e) => { setTo(Number(e.target.value)); setGet(EMPTY); }}>
          {others.map((i) => <option key={i} value={i}>{G.players[i].name}{ctl.bots[i] ? ' 🤖' : ''}</option>)}
        </select>
      </label>
      <div className="trade-sides">
        {side(from, give, setGive)}
        {side(to, get, setGet)}
      </div>
      {/* (Lo que no valdría se dice aquí, sin cerrar: si no, se perdía la oferta.) */}
      {why && why !== 'emptyTrade' && <p className="notice bad"><small>{errorText(why, lang)}</small></p>}
      <button className="big" disabled={!!why} onClick={() => { ctl.act(from, { t: 'propose', to, give, get }); onClose(); }}>{t('propose')}</button>
    </Modal>
  );
}
