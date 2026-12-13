import { useState } from 'react';
import { DEFAULT_BOARD, getBoard } from '../boards';
import { botNameIn } from '../engine/botNames';
import { NUMBER_LOCALE, colon, phrase } from '../i18n/langs';
import { ask } from './Confirm';
import { money } from './format';
import { clearHistory, loadHistory, totals } from './history';
import { useLang } from './i18n';
import { Icon } from './Icon';
import { ink } from './Landing';
import { useDialog } from './useDialog';

/** Historial de partidas de este navegador: totales por jugador y últimas partidas (como en Hotel). */
export function HistoryModal({ onClose }: { onClose: () => void }) {
  const { lang } = useLang();
  const tr = (es: string, en: string, p?: Record<string, string | number>) => phrase(lang, es, en, p);
  const [list, setList] = useState(loadHistory);
  const ref = useDialog<HTMLDivElement>(onClose);
  const B = getBoard(DEFAULT_BOARD);
  const m = (n: number) => money(B, n, lang);
  const who = (name: string, bot: boolean) => (bot ? botNameIn(name, lang) : name);
  const date = (t: number) => new Date(t).toLocaleString(NUMBER_LOCALE[lang], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const rows = totals(list);
  const record = list.reduce<{ amount: number; text: string } | null>((best, g) => {
    const b = g.maxRent;
    const bot = (n: string) => g.players.some((p) => p.name === n && p.bot);
    return b && (!best || b.amount > best.amount)
      ? { amount: b.amount, text: tr('{who} pagó {price} a {owner} en {square}', '{who} paid {price} to {owner} at {square}', { who: who(b.payer, bot(b.payer)), price: m(b.amount), owner: who(b.owner, bot(b.owner)), square: b.square }) }
      : best;
  }, null);
  return (
    <div className="modal" onClick={onClose}>
      <div className="modal-box history" ref={ref} role="dialog" aria-modal="true" aria-labelledby="history-title" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h2 id="history-title">📊 {tr('Historial', 'History')}</h2>
          <button className="icon-btn modal-close" onClick={onClose} aria-label={tr('Cerrar', 'Close')} title={tr('Cerrar', 'Close')}><Icon name="close" /></button>
        </div>
        {list.length === 0 ? (
          <p className="muted">{tr('Todavía no has terminado ninguna partida en este navegador.', "You haven't finished any game in this browser yet.")}</p>
        ) : (
          <div className="history-body">
            <div className="history-scroll">
              <table className="history-table">
                <thead><tr><th /><th>{tr('Partidas', 'Games')}</th><th>{tr('Victorias', 'Wins')}</th><th>{tr('% victorias', 'Win %')}</th><th>{tr('Alquileres cobrados', 'Rent collected')}</th><th>{tr('Mejor patrimonio', 'Best net worth')}</th></tr></thead>
                <tbody>
                  {rows.map((t) => (
                    <tr key={`${t.bot}:${t.name}`}>
                      <td><span className="dot" style={{ background: t.color }} /> {who(t.name, t.bot)}{t.bot ? ' 🤖' : ''}</td>
                      <td>{t.games}</td>
                      <td>{t.wins}{t.wins ? ' 🏆' : ''}</td>
                      <td>{Math.round((100 * t.wins) / t.games)}%</td>
                      <td>{m(t.rentIn)}</td>
                      <td>{m(t.bestWorth)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {record && <p className="history-record">💸 {tr('Alquiler récord', 'Record rent')}{colon(lang)}{record.text}</p>}
            <h3>{tr('Últimas partidas', 'Recent games')}</h3>
            <ul className="history-games">
              {list.slice(0, 30).map((g) => (
                <li key={g.id}>
                  <span className="when">{g.mode === 'online' ? '🌐' : '🎲'} {date(g.at)}</span>
                  <span className="who">
                    {g.players.map((p, i) => (
                      <span key={i} className={p.won ? 'won' : ''} style={{ color: ink(p.color) }}>{p.won ? '🏆 ' : ''}{who(p.name, p.bot)}</span>
                    ))}
                  </span>
                  <span className="turns">{tr('{n} turnos', '{n} turns', { n: g.turns })}</span>
                </li>
              ))}
            </ul>
            <button className="history-clear" onClick={() => ask(tr('¿Borrar todo el historial de este navegador?', 'Delete all the history in this browser?'), () => { clearHistory(); setList([]); }, { danger: true })}>
              {tr('Borrar historial', 'Clear history')}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
