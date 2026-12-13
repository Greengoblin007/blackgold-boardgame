// Esquema de los tableros.
//
// Un tablero se compone de dos ficheros:
//   - boards/layouts/<id>.json: la mecánica (40 casillas, precios, alquileres, efectos de las
//     tarjetas). Sin ningún texto: se define una vez y lo comparten varias ediciones.
//   - boards/editions/<id>.json: lo que se ve (nombres de casillas, moneda, textos de
//     tarjetas, colores opcionales) en el idioma de esa edición.

export type SquareKind = 'start' | 'property' | 'transit' | 'utility' | 'tax' | 'card' | 'jail' | 'rest' | 'goToJail';

export interface Square {
  id: string;
  kind: SquareKind;
  /** Solo propiedades. */
  group?: string;
  /** Propiedades, transportes y compañías. */
  price?: number;
  /** Propiedad: [solar, 1, 2, 3, 4 casas, hotel]. Transporte: [1, 2, 3, 4 en propiedad]. */
  rent?: number[];
  /** Compañía: multiplicador de los dados según cuántas tiene el dueño. */
  diceMultiplier?: number[];
  /** Lo que da la hipoteca (por defecto, la mitad del precio). */
  mortgage?: number;
  /** Impuesto. */
  amount?: number;
  /** Casilla de tarjeta: de qué mazo se roba. */
  deck?: string;
}

export interface Group {
  id: string;
  color: string;
  houseCost: number;
}

export type CardEffect =
  | { type: 'moveTo'; square: string }
  | { type: 'moveBy'; steps: number }
  /** Avanza hasta el próximo transporte o compañía; si tiene dueño, alquiler × rentFactor
   *  (transporte) o dados × diceMultiplier (compañía). */
  | { type: 'nearest'; kind: 'transit' | 'utility'; rentFactor?: number; diceMultiplier?: number }
  | { type: 'pay'; amount: number }
  | { type: 'collect'; amount: number }
  | { type: 'payEach'; amount: number }
  | { type: 'collectEach'; amount: number }
  | { type: 'repairs'; perHouse: number; perHotel: number }
  | { type: 'goToJail' }
  | { type: 'getOutOfJail' };

export interface CardDef {
  id: string;
  effect: CardEffect;
}

export interface Layout {
  id: string;
  startingCash: number;
  salary: number;
  jailFine: number;
  /** Intentos de sacar dobles en la cárcel; al agotarlos se paga y se sale. */
  maxJailTries: number;
  /** Valores de los billetes (debe estar el 1, para poder pagar cualquier importe). */
  denominations: number[];
  /** Billetes con que empieza cada jugador (suman startingCash). */
  startingNotes: Record<string, number>;
  bank: { houses: number; hotels: number };
  groups: Group[];
  squares: Square[];
  decks: Record<string, CardDef[]>;
}

export interface Currency {
  symbol: string;
  position: 'prefix' | 'suffix';
  /** Se multiplica a todos los importes al mostrarlos (el motor siempre cuenta en unidades del layout). */
  scale: number;
}

export interface Edition {
  id: string;
  layout: string;
  /** Idioma de los textos de la edición (independiente del de la interfaz). */
  language: string;
  title: string;
  description?: string;
  currency: Currency;
  names: Record<string, string>;
  groupColors?: Record<string, string>;
  /** Iconos propios de las casillas especiales (si no, los de siempre: tren, rayo…). */
  icons?: Partial<Record<SquareKind, string>>;
  /** Bandera de cada casilla que es un país (código ISO de dos letras: public/flags/<código>.svg). */
  flags?: Record<string, string>;
  decks: Record<string, string>;
  cards: Record<string, string>;
}

/** Layout + edición, ya unidos: lo que usan el motor y la interfaz. */
export interface Board {
  id: string;
  title: string;
  description: string;
  language: string;
  currency: Currency;
  layout: Layout;
  squares: (Square & { name: string })[];
  groups: Record<string, Group>;
  /** Índices de las casillas de cada grupo. */
  groupSquares: Record<string, number[]>;
  jailIndex: number;
  deckNames: Record<string, string>;
  /** Icono de cada clase de casilla especial (los de la edición, o los de siempre). */
  icons: Partial<Record<SquareKind, string>>;
  /** Bandera de cada casilla (por id), si la edición las trae. */
  flags: Record<string, string>;
  cardText: Record<string, string>;
  cards: Record<string, CardDef>;
}
