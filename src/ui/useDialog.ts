import { useEffect, useRef } from 'react';

/**
 * Comportamiento común de las ventanas: Escape las cierra, el foco entra en ellas (y Tab no
 * se escapa a los botones de detrás) y, al cerrarlas, vuelve a donde estaba.
 */
export function useDialog<T extends HTMLElement>(onClose: () => void) {
  const ref = useRef<T>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    const box = ref.current;
    const focusables = () => [...(box?.querySelectorAll<HTMLElement>('button:not(:disabled), input, select, textarea, [href], [tabindex]:not([tabindex="-1"])') ?? [])];
    (focusables()[0] ?? box)?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      // Solo la ventana de encima (la última abierta) atiende las teclas.
      const open = document.querySelectorAll('[role="dialog"]');
      if (open[open.length - 1] !== box) return;
      if (e.key === 'Escape') { e.stopPropagation(); close.current(); return; }
      if (e.key !== 'Tab') return;
      const f = focusables();
      if (!f.length) return;
      const i = f.indexOf(document.activeElement as HTMLElement);
      if (e.shiftKey && i <= 0) { e.preventDefault(); f[f.length - 1].focus(); }
      else if (!e.shiftKey && (i === f.length - 1 || i < 0)) { e.preventDefault(); f[0].focus(); }
    };
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('keydown', onKey); prev?.focus?.({ preventScroll: true }); };
  }, []);
  return ref;
}
