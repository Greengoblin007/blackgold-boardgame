// Preguntas de sí o no («¿Seguro que quieres abandonar?») en una ventana del juego, en vez del
// confirm() del navegador: hay navegadores (y vistas dentro de otras apps) que lo cierran solo
// y contestan «no» sin enseñarlo, y entonces el botón parecía no hacer nada.

import { useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { useLang } from './i18n';
import { overlayRoot } from './overlays';
import { useDialog } from './useDialog';

type Ask = { text: string; danger: boolean; answer: (yes: boolean) => void };
let current: Ask | null = null;
const subs = new Set<() => void>();
const set = (a: Ask | null) => { current = a; subs.forEach((f) => f()); };

/** Pregunta y, si dice que sí, hace `then`. (Una pregunta nueva contesta «no» a la anterior.) */
export function ask(text: string, then: () => void, { danger = false } = {}) {
  current?.answer(false);
  set({ text, danger, answer: (yes) => { set(null); if (yes) then(); } });
}

/** La ventana de la pregunta en curso (una sola, montada en App). */
export function ConfirmHost() {
  const a = useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => current);
  return a ? createPortal(<ConfirmBox key={a.text} a={a} />, overlayRoot()) : null;
}

function ConfirmBox({ a }: { a: Ask }) {
  const { t } = useLang();
  const ref = useDialog<HTMLDivElement>(() => a.answer(false));
  return (
    <div className="modal" onClick={() => a.answer(false)}>
      <div className="modal-box confirm-box" ref={ref} role="dialog" aria-modal="true" aria-label={a.text} onClick={(e) => e.stopPropagation()}>
        <p>{a.text}</p>
        <div className="confirm-actions">
          <button onClick={() => a.answer(false)}>{t('cancel')}</button>
          <button className={`big${a.danger ? ' danger' : ''}`} onClick={() => a.answer(true)}>{t('confirmYes')}</button>
        </div>
      </div>
    </div>
  );
}
