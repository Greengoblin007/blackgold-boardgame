// Resumen del final de la partida, en el centro del tablero: la clasificación, la gráfica de
// cómo le ha ido a cada uno turno a turno y los momentos que más han dolido (o alegrado).

import { useState } from 'react';
import type { Board } from '../boards/types';
import { PLAYER_COLORS, netWorth, type GameState } from '../engine/engine';
import { money } from './format';
import { useLang } from './i18n';
import { ink } from './Landing';

const colorOf = (G: GameState, p: number) => PLAYER_COLORS[G.players[p].color];

const W = 300;
const H = 120;

export function GameSummary({ G, B }: { G: GameState; B: Board }) {
  const { t, lang } = useLang();
  const [hidden, setHidden] = useState(false);
  const m = (n: number) => money(B, n, lang);
  const st = G.stats;
  const worth = st?.worth ?? [G.players.map((_, i) => netWorth(G, i))];
  // Clasificación: el ganador, y luego los que aguantaron más (y con más dinero al caer).
  const lastAlive = (i: number) => {
    for (let k = worth.length - 1; k >= 0; k--) if (worth[k][i] > 0) return k;
    return -1;
  };
  const peak = (i: number) => Math.max(...worth.map((w) => w[i]));
  const order = G.players.map((_, i) => i).sort((a, b) =>
    (b === G.winner ? 1 : 0) - (a === G.winner ? 1 : 0) || lastAlive(b) - lastAlive(a) || netWorth(G, b) - netWorth(G, a));
  if (hidden) return <button className="summary-show" onClick={() => setHidden(false)}>📊 {t('summaryTitle')}</button>;

  // La gráfica: una línea por jugador, del patrimonio al empezar cada turno.
  const max = Math.max(1, ...worth.flat());
  const x = (k: number) => (worth.length > 1 ? (k / (worth.length - 1)) * W : W / 2);
  const y = (v: number) => H - (v / max) * (H - 6) - 3;
  const best = st ? st.rentIn.reduce((a, v, i) => (v > st.rentIn[a] ? i : a), 0) : -1;
  const sq = st ? Object.entries(st.rentSq).sort((a, b) => b[1] - a[1])[0] : undefined;
  const name = (i: number) => <b style={{ color: ink(colorOf(G, i)) }}>{G.players[i].name}</b>;

  return (
    <section className="summary" aria-label={t('summaryTitle')}>
      <header>
        <h2>📊 {t('summaryTitle')}</h2>
        <button className="icon-btn" onClick={() => setHidden(true)} aria-label={t('close')} title={t('close')}>✕</button>
      </header>
      <ol className="summary-rank">
        {order.map((i, k) => (
          <li key={i} className={G.players[i].out ? 'out' : ''}>
            <span className="pos">{k === 0 ? '🏆' : `${k + 1}.`}</span>
            <span className="dot" style={{ background: colorOf(G, i) }} />
            {name(i)}
            <span className="worth">{G.players[i].out ? t('bankruptTag') : m(netWorth(G, i))}</span>
            <small>{t('summaryPeak', { m: m(peak(i)) })}</small>
          </li>
        ))}
      </ol>
      {worth.length > 1 && (
        <figure className="summary-chart">
          <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={t('summaryChart')}>
            {[0.25, 0.5, 0.75].map((f) => <line key={f} x1={0} x2={W} y1={y(max * f)} y2={y(max * f)} className="grid" />)}
            {G.players.map((_, i) => (
              <polyline key={i} fill="none" stroke={colorOf(G, i)} strokeWidth={i === G.winner ? 2.6 : 1.6} strokeLinejoin="round" vectorEffect="non-scaling-stroke"
                points={worth.map((w, k) => `${x(k).toFixed(1)},${y(w[i]).toFixed(1)}`).join(' ')} />
            ))}
          </svg>
          <figcaption>
            <span>{t('summaryChart')}</span>
            <span>{t('summaryTurns', { n: worth.length - 1 })} · {t('summaryMax', { m: m(max) })}</span>
          </figcaption>
        </figure>
      )}
      {st && (
        <ul className="summary-facts">
          {st.rentIn[best] > 0 && <li>💰 {t('summaryLandlord')}: {name(best)} · {m(st.rentIn[best])}</li>}
          {sq && <li>🏠 {t('summaryStreet')}: <b>{B.squares[Number(sq[0])].name}</b> · {m(sq[1])}</li>}
          {st.maxRent && (
            <li>😱 {t('summaryOuch')}: {name(st.maxRent.from)} → {name(st.maxRent.to)} · {m(st.maxRent.m)} <small>({B.squares[st.maxRent.sq].name})</small></li>
          )}
        </ul>
      )}
    </section>
  );
}
