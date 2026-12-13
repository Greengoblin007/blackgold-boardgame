import type { Key } from '../../ui/i18n';

/** Los textos de un tablero en otro idioma (lo que falte, sale en el de la edición). */
export interface BoardText {
  title?: string;
  description?: string;
  /** Por id de casilla (s00…s39). */
  names?: Record<string, string>;
  /** Por id de mazo (fortune, council). */
  decks?: Record<string, string>;
  /** Por id de tarjeta (f01…, c01…), con los mismos huecos: {amount}, {square}, {steps}… */
  cards?: Record<string, string>;
}

/** Un idioma: los textos con nombre, las frases sueltas (por su texto en español) y los tableros. */
export interface Locale {
  keys: Partial<Record<Key, string>>;
  phrases: Record<string, string>;
  boards: Record<string, BoardText>;
}
