// Pagar a mano (modo pausado, como en Hotel): al tocarte pagar salen tus billetes en grande y los
// vas entregando tú, uno a uno, como en la mesa (si te pasas, te devuelven el cambio);
// «Propuesta del juego» los pone de golpe. Si te quedas un rato sin tocar nada, se paga sola.
// También sirve para devolver un cambio: entonces tiene que ser justo.

import { phrase } from '../i18n/langs';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import type { Board } from '../boards/types';
import { choosePayment, emptyNotes, exact, total, type Notes } from '../engine/wallet';
import { Note } from './Banknotes';
import { money } from './format';
import { useLang } from './i18n';
import { ink } from './Landing';
import { Named } from './Named';
import { sfx } from './sound';

/** Si pasa este tiempo sin que toques un billete, se paga sola. */
const AUTO_MS = 15_000;
/** El cambio, si no lo das, se da solo antes (el que pagó está esperando). */
const CHANGE_AUTO_MS = 10_000;

/** Qué se paga: el encabezado grande de la bandeja. */
export type PayKind = 'buy' | 'build' | 'unmortgage' | 'jail' | 'rent' | 'pay' | 'change';

/** Un pago pendiente: cuánto, a quién y qué hacer con los billetes elegidos. */
export interface PayRequest {
  key: string;
  kind: PayKind;
  amount: number;
  /** A quién: su nombre, o null si es la banca. */
  to: string | null;
  wallet: Notes;
  pay: (notes: Notes) => void;
  /** Si se puede echar atrás (una compra); un alquiler, no. */
  cancel?: () => void;
  /** Los jugadores (sus nombres van en el color de su ficha) y el color de quien paga. */
  players: { name: string; color: string }[];
  color: string;
  /** La de un rival, mientras su puntero repite el pago (como en Hotel): empieza vacía, no se
   *  toca y habla de él (`by`, su nombre), no de «tú». */
  spectate?: boolean;
  by?: string;
}

// --- La bandeja de un rival, mientras su puntero entrega los billetes ---------------------
let ghostReq: PayRequest | null = null;
const ghostSubs = new Set<() => void>();
export function setGhostPay(req: PayRequest | null) { ghostReq = req; ghostSubs.forEach((f) => f()); }
export const useGhostPay = () => useSyncExternalStore((f) => { ghostSubs.add(f); return () => { ghostSubs.delete(f); }; }, () => ghostReq);

export function PayTray({ req, B }: { req: PayRequest | null; B: Board }) {
  if (!req) return null;
  return createPortal(<Tray key={req.key} req={req} B={B} />, document.querySelector('.game') ?? document.body);
}

function Tray({ req, B }: { req: PayRequest; B: Board }) {
  const { lang } = useLang();
  const tr = (es: string, en: string, p?: Record<string, string | number>) => phrase(lang, es, en, p);
  const m = (n: number) => money(B, n, lang);
  const D = B.layout.denominations;
  const isChange = req.kind === 'change';
  // (El cambio, justo: el que dé el juego con tus billetes; un pago, lo que menos se pase.)
  const suggested = () => (isChange ? exact(D, req.wallet, req.amount) ?? emptyNotes(D) : choosePayment(D, req.wallet, req.amount));
  // Empieza vacía: los billetes los eliges tú.
  const [hand, setHand] = useState<Notes>(() => emptyNotes(D));
  const handed = total(hand);
  const short = req.amount - handed;
  const over = handed - req.amount;
  const ok = isChange ? handed === req.amount : short <= 0;
  const sent = useRef(false);
  const send = (notes: Notes) => {
    if (sent.current) return;
    sent.current = true;
    sfx.notes(Math.min(6, Math.max(2, Object.values(notes).reduce((a, b) => a + b, 0))));
    req.pay(notes);
  };
  // Si te quedas un rato sin tocar nada, se paga sola (con lo elegido si llega; si no, con lo que
  // propone el juego). Cada billete que tocas vuelve a dar ese tiempo.
  const latest = useRef(hand);
  latest.current = hand;
  const touches = useRef({ hand, n: 0 });
  if (touches.current.hand !== hand) touches.current = { hand, n: touches.current.n + 1 };
  useEffect(() => {
    if (req.spectate) return;
    const good = (n: Notes) => (isChange ? total(n) === req.amount : total(n) >= req.amount);
    const t = setTimeout(() => send(good(latest.current) ? latest.current : suggested()), isChange ? CHANGE_AUTO_MS : AUTO_MS);
    return () => clearTimeout(t);
  }, [hand]); // eslint-disable-line react-hooks/exhaustive-deps

  const left = (d: number) => (req.wallet[d] ?? 0) - (hand[d] ?? 0);
  const give = (d: number) => { if (left(d) > 0) { sfx.note(); setHand({ ...hand, [d]: (hand[d] ?? 0) + 1 }); } };
  const takeBack = (d: number) => { if ((hand[d] ?? 0) > 0) { sfx.note(true); setHand({ ...hand, [d]: hand[d] - 1 }); } };

  const TITLES: Record<PayKind, [string, string, string]> = {
    buy: [tr('COMPRAR', 'BUY'), 'buy', ''],
    build: [tr('CONSTRUIR', 'BUILD'), 'buy', ''],
    unmortgage: [tr('LEVANTAR HIPOTECA', 'LIFT MORTGAGE'), 'buy', ''],
    jail: [tr('PAGAR LA MULTA', 'PAY THE FINE'), 'plain', ''],
    rent: [tr('PAGAR ALQUILER', 'PAY RENT'), 'loss', ''],
    pay: [tr('PAGAR', 'PAY'), 'plain', ''],
    change: [tr('DEVOLVER EL CAMBIO', 'GIVE CHANGE'), 'change', ''],
  };
  const [title, tone] = TITLES[req.kind];
  const by = req.by;
  const what = by !== undefined
    ? isChange
      ? tr('{w} devuelve {a} de cambio a {b}', '{w} gives {a} change to {b}', { w: by, a: m(req.amount), b: req.to ?? '' })
      : req.to === null
        ? tr('{w} paga {a} a la banca', '{w} pays {a} to the bank', { w: by, a: m(req.amount) })
        : tr('{w} paga {a} a {b}', '{w} pays {a} to {b}', { w: by, a: m(req.amount), b: req.to })
    : isChange
    ? tr('Devuelves {a} de cambio a {b}', 'You give {a} change to {b}', { a: m(req.amount), b: req.to ?? '' })
    : req.to === null
      ? tr('Pagas {a} a la banca', 'You pay {a} to the bank', { a: m(req.amount) })
      : tr('Pagas {a} a {b}', 'You pay {a} to {b}', { a: m(req.amount), b: req.to });
  const sum = by !== undefined
    ? tr('Entrega {a}', 'Hands over {a}', { a: m(handed) })
    : isChange
    ? short > 0 ? tr('Devuelves {a} · faltan {b}', 'You give {a} · {b} short', { a: m(handed), b: m(short) })
      : over > 0 ? tr('Devuelves {a} · te pasas {b}', 'You give {a} · {b} too much', { a: m(handed), b: m(over) })
        : tr('Devuelves {a} · justo', 'You give {a} · exact', { a: m(handed) })
    : short > 0 ? tr('Entregas {a} · faltan {b}', 'You hand over {a} · {b} short', { a: m(handed), b: m(short) })
      : over > 0 ? tr('Entregas {a} · te devuelven {b}', 'You hand over {a} · you get {b} back', { a: m(handed), b: m(over) })
        : tr('Entregas {a} · justo', 'You hand over {a} · exact', { a: m(handed) });

  return (
    <div className={`pay-tray${req.spectate ? ' spectating' : ''}`} role="dialog" aria-modal="false" aria-label={title}>
      <div className="pay-box" style={{ '--payer': req.color, '--payer-ink': ink(req.color) } as React.CSSProperties}>
        <div className={`pay-title ${tone}`}>{title}</div>
        <div className="pay-head">
          <span className="pay-what"><Named players={req.players} text={what} /></span>
          <span className="pay-cash">{by !== undefined ? tr('{w} tiene {a}', '{w} has {a}', { w: by, a: m(total(req.wallet)) }) : tr('Tienes {a}', 'You have {a}', { a: m(total(req.wallet)) })}</span>
          {!req.spectate && <span key={touches.current.n} className="pay-timer" style={{ animationDuration: `${isChange ? CHANGE_AUTO_MS : AUTO_MS}ms` }} aria-hidden />}
        </div>
        {/* Tu cartera: toca un billete para entregarlo. */}
        <div className="pay-wallet">
          {D.map((d) => (
            <button key={d} className={`pay-pile${left(d) ? '' : ' empty'}`} disabled={!left(d)} onClick={() => give(d)} data-ghost={`give-${d}`}
              title={tr('Entregar un billete de {a}', 'Hand over a {a} note', { a: m(d) })}>
              <NoteStack d={d} n={left(d)} B={B} />
              <span className="count">×{left(d)}</span>
            </button>
          ))}
        </div>
        {/* Lo que entregas: toca un billete para quedártelo. */}
        <div className="pay-hand" aria-label={tr('Lo que entregas', 'What you hand over')}>
          {D.filter((d) => (hand[d] ?? 0) > 0).map((d) => (
            <button key={d} className="pay-note" onClick={() => takeBack(d)} title={tr('Quedarte un billete de {a}', 'Keep one {a} note', { a: m(d) })}>
              <NoteStack d={d} n={hand[d]} B={B} />
              {hand[d] > 1 && <span className="count">×{hand[d]}</span>}
            </button>
          ))}
          {handed === 0 && !req.spectate && <span className="pay-empty">{tr('Toca tus billetes para entregarlos', 'Tap your notes to hand them over')}</span>}
        </div>
        <div className={`pay-sum${!ok ? ' short' : ''}`}>{sum}</div>
        <div className="pay-actions">
          {req.cancel && !req.spectate && <button className="pay-minor" onClick={() => { sent.current = true; req.cancel!(); }}>{tr('Volver', 'Back')}</button>}
          {!req.spectate && <button className="pay-minor" onClick={() => { sfx.notes(3); setHand(suggested()); }}>{tr('Propuesta del juego', 'Suggested')}</button>}
          <button className="big pay-go" data-ghost="payGo" disabled={!ok} onClick={() => send(hand)}>{isChange ? tr('DEVOLVER', 'GIVE BACK') : tr('PAGAR', 'PAY')}</button>
        </div>
      </div>
    </div>
  );
}

/** Un montón de billetes del mismo valor, como en la mesa (vacío, se ve la silueta). */
function NoteStack({ d, n, B }: { d: number; n: number; B: Board }) {
  const shown = Math.max(1, Math.min(n, 6));
  return (
    <span className={`note-stack${n ? '' : ' empty'}`}>
      {Array.from({ length: shown }, (_, i) => (
        <Note key={i} d={d} B={B} style={{ transform: `translate(${i * 3}%, ${-i * 7}%) rotate(${(i % 2 ? 1 : -1) * Math.min(i, 3) * 1.6}deg)` }} />
      ))}
    </span>
  );
}
