// Primera partida guiada: la primera vez que te pasa algo (tirar, comprar, pagar con billetes,
// recoger lo que te da la banca, robar tarjeta, construir, el calabozo), un bocadillo te explica
// qué hacer. Cada consejo sale una sola vez en este navegador; «No más consejos» los quita todos.

import { useEffect, useRef, useState } from 'react';
import type { Board } from '../boards/types';
import { whyNotBuild, type GameState } from '../engine/engine';
import { useLang, type Key } from './i18n';

const KEY = 'solares.tips';

type Tip = 'tipRoll' | 'tipBuy' | 'tipPay' | 'tipPickup' | 'tipDraw' | 'tipBuild' | 'tipJail' | 'tipChange';

function seenTips(): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(KEY) ?? '[]'));
  } catch {
    return new Set();
  }
}
function remember(tips: Set<string>) {
  try {
    localStorage.setItem(KEY, JSON.stringify([...tips]));
  } catch {
    /* sin almacenamiento: los consejos volverán a salir */
  }
}

/** Qué consejo toca ahora para `p` (quien juega en esta pantalla), si alguno. */
function tipFor(G: GameState, B: Board, p: number, ui: { paying: boolean; pickup: boolean; giving: boolean }): Tip | null {
  if (ui.giving) return 'tipChange';
  if (ui.paying) return 'tipPay';
  if (ui.pickup) return 'tipPickup';
  const ph = G.phase;
  if (G.trade || G.turn !== p) return null;
  if (ph.t === 'draw') return 'tipDraw';
  if (ph.t === 'buy') return 'tipBuy';
  if (ph.t === 'roll' && G.players[p].inJail) return 'tipJail';
  if ((ph.t === 'roll' || ph.t === 'end') && G.holdings.some((_, i) => !whyNotBuild(G, B, p, i))) return 'tipBuild';
  if (ph.t === 'roll' || ph.t === 'order') return 'tipRoll';
  return null;
}

export function TipBubble({ G, B, p, paying, pickup, giving, busy }: { G: GameState; B: Board; p: number | null; paying: boolean; pickup: boolean; giving: boolean; busy: boolean }) {
  const { t } = useLang();
  const [seen, setSeen] = useState(seenTips);
  const tip = p === null || seen.has('all') ? null : tipFor(G, B, p, { paying, pickup, giving });
  const show = tip && !seen.has(tip) ? tip : null;
  // Se da por visto en cuanto pasa la situación (aunque no se pulse «Entendido»), si llegó a verse.
  // (Se mira el cambio de situación, no la limpieza del efecto: en desarrollo React la hace dos veces.)
  const last = useRef<{ tip: Tip | null; shown: boolean }>({ tip: null, shown: false });
  if (show && show === last.current.tip && !busy) last.current.shown = true;
  useEffect(() => {
    const prev = last.current;
    if (prev.tip === show) return;
    if (prev.tip && prev.shown) setSeen((s) => { const n = new Set(s).add(prev.tip!); remember(n); return n; });
    last.current = { tip: show, shown: !!show && !busy };
  }, [show, busy]);
  if (!show || busy) return null;
  const close = (all?: boolean) => setSeen((s) => { const n = new Set(s).add(all ? 'all' : show); remember(n); return n; });
  return (
    <div className="tip-bubble" role="note">
      <span className="tip-icon" aria-hidden>💡</span>
      <p>{t(show as Key)}</p>
      <div className="tip-actions">
        <button onClick={() => close(true)}>{t('tipNoMore')}</button>
        <button className="ok" onClick={() => close()}>{t('tipOk')}</button>
      </div>
    </div>
  );
}
