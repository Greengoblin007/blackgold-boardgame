import { useEffect, useState } from 'react';

/** Móvil en vertical (lo mismo que las reglas del CSS para teléfonos). */
export const PHONE_PORTRAIT = '(max-width: 640px) and (orientation: portrait)';

/** Si la pantalla cumple `query` ahora (y se actualiza al girarla o cambiar de tamaño). */
export function useMedia(query: string): boolean {
  const [on, setOn] = useState(() => typeof matchMedia === 'function' && matchMedia(query).matches);
  useEffect(() => {
    const m = matchMedia(query);
    const change = () => setOn(m.matches);
    change();
    m.addEventListener('change', change);
    return () => m.removeEventListener('change', change);
  }, [query]);
  return on;
}
