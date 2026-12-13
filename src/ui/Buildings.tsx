// Las instalaciones de los países (Oro Negro): piezas pequeñas en perspectiva, como las de un
// tablero de verdad. En lugar de casas, pozos (un balancín de bombeo); en lugar de hotel, una
// refinería (torres de destilación, un tanque y la antorcha encendida).

/** Un pozo: el balancín que cabecea sobre su torre en A, con la cabeza de caballo, la biela y
 *  la manivela, sobre una losa. */
export function HouseIcon() {
  return (
    <svg className="piece house" viewBox="0 0 20 20" aria-hidden>
      {/* Losa, cabeza del pozo y varilla que baja de la cabeza del balancín. */}
      <path d="M0.8 17.2 H19.2 L18.2 19.4 H1.8 Z" fill="#4a4136" />
      <rect x="2.2" y="14.6" width="2.6" height="2.8" rx="0.4" fill="#2c2620" />
      <path d="M3.5 7.6 V14.8" stroke="#1f1a15" strokeWidth="0.9" />
      {/* Torre en A (patas) y la manivela con su contrapeso. */}
      <path d="M7.4 17.2 L10.2 6.6 L13 17.2" fill="none" stroke="#3b3b40" strokeWidth="1.6" strokeLinejoin="round" />
      <path d="M8.4 13.2 H12" stroke="#3b3b40" strokeWidth="1" />
      <circle cx="15.6" cy="14.4" r="2.6" fill="#55555c" stroke="#26262a" strokeWidth="0.6" />
      <path d="M16.4 8.4 L15.6 14.4" stroke="#26262a" strokeWidth="1" />
      {/* El balancín (amarillo) con la cabeza de caballo curva a la izquierda. */}
      <path d="M5.2 6.2 L17.6 8.2 L17.4 9.6 L5 7.6 Z" fill="#f2b705" stroke="#8a6200" strokeWidth="0.5" strokeLinejoin="round" />
      <path d="M5.4 5.2 Q2.2 5.2 2.6 8.6 L3.9 8.8 Q3.6 6.6 5.6 6.6 Z" fill="#f2b705" stroke="#8a6200" strokeWidth="0.5" strokeLinejoin="round" />
      <circle cx="10.2" cy="7.1" r="0.9" fill="#26262a" />
    </svg>
  );
}

/** Una refinería: dos torres de destilación con sus aros, un tanque redondo y la antorcha con
 *  su llama, sobre una losa. */
export function HotelIcon() {
  return (
    <svg className="piece hotel" viewBox="0 0 34 22" aria-hidden>
      {/* Losa. */}
      <path d="M0.8 19.2 H33.2 L32.2 21.6 H1.8 Z" fill="#4a4136" />
      {/* Tanque (cilindro con su tapa). */}
      <path d="M20.4 12.4 V19.4 H31.6 V12.4" fill="#c9ced6" stroke="#5b616b" strokeWidth="0.7" />
      <ellipse cx="26" cy="12.4" rx="5.6" ry="1.6" fill="#e9ecf0" stroke="#5b616b" strokeWidth="0.7" />
      <path d="M20.4 15.6 Q26 17.2 31.6 15.6" fill="none" stroke="#8a919c" strokeWidth="0.6" />
      {/* Torres de destilación, con luz a un lado y sus aros. */}
      <rect x="4.2" y="3.4" width="4.4" height="16" rx="1.4" fill="#d7dbe1" stroke="#5b616b" strokeWidth="0.7" />
      <rect x="10.4" y="6.6" width="5.2" height="12.8" rx="1.6" fill="#c3c8d0" stroke="#5b616b" strokeWidth="0.7" />
      {[6.6, 10, 13.4, 16.6].map((y) => <path key={`a${y}`} d={`M4.2 ${y} H8.6`} stroke="#8a919c" strokeWidth="0.6" />)}
      {[9.6, 12.8, 16].map((y) => <path key={`b${y}`} d={`M10.4 ${y} H15.6`} stroke="#8a919c" strokeWidth="0.6" />)}
      {/* Tubería entre torres y tanque. */}
      <path d="M8.6 15 H10.4 M15.6 17 H20.4" stroke="#5b616b" strokeWidth="0.9" />
      {/* Antorcha (chimenea fina) con la llama. */}
      <path d="M17.6 19.4 V3.8" stroke="#5b616b" strokeWidth="1.1" />
      <path d="M17.6 0.6 Q19.6 2.4 18.4 3.9 Q17.6 4.6 16.8 3.9 Q15.8 2.6 17.6 0.6 Z" fill="#ff8a1c" />
      <path d="M17.6 2 Q18.5 3 17.9 3.7 Q17.6 4 17.3 3.7 Q16.9 3 17.6 2 Z" fill="#ffe14a" />
    </svg>
  );
}
