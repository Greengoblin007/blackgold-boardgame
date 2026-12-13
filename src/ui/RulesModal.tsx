// Las reglas en una ventana, de un vistazo (como en Hotel): el objetivo arriba y, debajo, tarjetas
// con iconos del propio tablero (las casillas, los pozos y la refinería, los colores de las
// regiones) y las cifras de verdad de la edición (sueldo, multa, alquileres…).

import type { ReactNode } from 'react';
import { DEFAULT_BOARD, getBoard } from '../boards';
import { colon, phrase } from '../i18n/langs';
import { HotelIcon, HouseIcon } from './Buildings';
import { deckColor } from './Cards';
import { money } from './format';
import { useLang } from './i18n';
import { Icon } from './Icon';
import { useDialog } from './useDialog';

type Item = { icon: ReactNode; b: string; t: string };

export function RulesModal({ onClose }: { onClose: () => void }) {
  const { t, lang } = useLang();
  const tr = (es: string, en: string, p?: Record<string, string | number>) => phrase(lang, es, en, p);
  const ref = useDialog<HTMLDivElement>(onClose);
  const B = getBoard(DEFAULT_BOARD);
  const L = B.layout;
  const m = (n: number) => money(B, n, lang);
  const of = (kind: string) => B.squares.filter((s) => s.kind === kind);
  const names = (kind: string) => [...new Set(of(kind).map((s) => s.name))].join(' · ');
  const transit = of('transit')[0];
  const utility = of('utility')[0];
  const decks = Object.keys(L.decks);
  const swatch = (
    <span className="rules-swatch" aria-hidden>
      {Object.values(B.groups).slice(0, 4).map((g, i) => <i key={i} style={{ background: g.color }} />)}
    </span>
  );
  const card = (
    <span className="rules-ic rules-cards" aria-hidden>
      {decks.map((d) => <i key={d} style={{ color: deckColor(B, d) }}>?</i>)}
    </span>
  );
  const ic = (e: ReactNode) => <span className="rules-ic" aria-hidden>{e}</span>;

  const sections: { h: string; icon: string; items: Item[] }[] = [
    {
      h: tr('El turno', 'Your turn'), icon: '🎲',
      items: [
        { icon: ic('🎲'), b: tr('Dos dados', 'Two dice'), t: tr('avanzas lo que sumen; con dobles vuelves a tirar.', 'move the total you roll; roll doubles and you go again.') },
        { icon: ic(B.icons.start), b: B.squares[0].name, t: tr('cada vez que pasas por ella cobras {m}.', 'every time you pass it you collect {m}.', { m: m(L.salary) }) },
        { icon: ic('🛃'), b: tr('Tres dobles seguidos', 'Three doubles in a row'), t: tr('te retienen en la aduana.', 'get you held at customs.') },
        { icon: ic('🤝'), b: tr('Intercambios', 'Trades'), t: tr('en cualquier momento puedes proponer cambiar países, dinero o tarjetas.', 'at any time you can offer to swap countries, money or cards.') },
      ],
    },
    {
      h: tr('Las casillas', 'The squares'), icon: '🗺️',
      items: [
        { icon: swatch, b: tr('Países', 'Countries'), t: tr('cómpralos y completa su región (mismo color) para poder construir.', 'buy them and complete their region (same colour) to be able to build.') },
        { icon: ic(B.icons.transit), b: tr('Rutas marítimas', 'Sea routes'), t: tr('cobran {list} según cuántas tenga el dueño.', 'charge {list} depending on how many the owner has.', { list: transit.rent!.map(m).join(' / ') }) },
        { icon: ic(B.icons.utility), b: names('utility'), t: tr('cobran {a}× los dados, o {b}× si el dueño tiene las dos.', 'charge {a}× the roll, or {b}× if the owner has both.', { a: utility.diceMultiplier![0], b: utility.diceMultiplier![1] }) },
        { icon: card, b: decks.map((d) => B.deckNames[d]).join(' · '), t: tr('robas una tarjeta y haces lo que dice.', 'draw a card and do what it says.') },
        { icon: ic(B.icons.tax), b: names('tax'), t: tr('pagas lo que marca la casilla.', 'pay what the square says.') },
        { icon: ic(B.icons.rest), b: names('rest'), t: tr('descansas: aquí no pasa nada.', 'take a break: nothing happens here.') },
      ],
    },
    {
      h: tr('Pozos y refinerías', 'Wells and refineries'), icon: '🛢️',
      items: [
        { icon: <span className="rules-ic rules-piece" aria-hidden><HouseIcon /></span>, b: tr('Pozos', 'Wells'), t: tr('con toda una región (y nada hipotecado), construye en tu turno: hasta 4 por país, repartiendo por igual.', 'with a whole region (and nothing mortgaged), build on your turn: up to 4 per country, spread evenly.') },
        { icon: <span className="rules-ic rules-piece" aria-hidden><HotelIcon /></span>, b: tr('Refinería', 'Refinery'), t: tr('con 4 pozos, la refinería: el alquiler más alto.', 'after 4 wells, the refinery: the highest rent.') },
        { icon: <span className="rules-ic rules-x2" aria-hidden>×2</span>, b: tr('Región completa', 'Complete region'), t: tr('un país sin pozos cobra el doble.', 'a country without wells charges double.') },
        { icon: ic('💵'), b: tr('Vender', 'Selling'), t: tr('el banco te devuelve la mitad de lo que costaron.', 'the bank gives back half of what they cost.') },
      ],
    },
    {
      h: tr('Comprar, subastar e hipotecar', 'Buying, auctions and mortgages'), icon: '🏷️',
      items: [
        { icon: ic('🏷️'), b: tr('Comprar', 'Buying'), t: tr('si caes en algo sin dueño, puedes comprarlo por su precio.', 'land on something unowned and you can buy it at its price.') },
        { icon: ic('🔨'), b: tr('Subasta', 'Auction'), t: tr('si no lo compras, pujan todos por turnos y gana la puja más alta.', "if you don't buy it, everyone bids in turn and the highest bid wins.") },
        { icon: ic('🏦'), b: tr('Hipotecar', 'Mortgaging'), t: tr('te da la mitad del precio, pero no cobra alquiler; levantarla cuesta un 10 % más.', 'gives you half the price, but it charges no rent; lifting it costs 10% more.') },
      ],
    },
    {
      h: tr('La aduana', 'Customs'), icon: '🛃',
      items: [
        { icon: ic('🎲'), b: tr('Saca dobles', 'Roll doubles'), t: tr('y sales con esa tirada.', 'and you leave with that roll.') },
        { icon: ic('💵'), b: tr('Paga {m}', 'Pay {m}', { m: m(L.jailFine) }), t: tr('antes de tirar.', 'before rolling.') },
        { icon: ic('🗝️'), b: tr('Tarjeta «sales gratis»', 'Get-out-of-customs-free card'), t: tr('si tienes una, úsala.', 'if you have one, use it.') },
        { icon: ic('3️⃣'), b: tr('Al tercer intento', 'On the third try'), t: tr('si no sacas dobles, pagas la multa y sales.', "if you don't roll doubles, you pay the fine and leave.") },
      ],
    },
    {
      h: tr('Deudas y quiebra', 'Debts and bankruptcy'), icon: '💸',
      items: [
        { icon: ic('⚠️'), b: tr('Si no te llega', "If you can't pay"), t: tr('vende pozos y refinerías o hipoteca.', 'sell wells and refineries, or mortgage.') },
        { icon: ic('💀'), b: tr('Quiebra', 'Bankruptcy'), t: tr('si aun así no llegas, todo pasa a quien le debías (o al banco).', "if it's still not enough, everything goes to your creditor (or the bank).") },
      ],
    },
  ];

  return (
    <div className="modal" onClick={onClose}>
      <div className="modal-box rules" ref={ref} role="dialog" aria-modal="true" aria-labelledby="rules-title" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h2 id="rules-title">📖 {tr('Cómo se juega', 'How to play')}</h2>
          <button className="icon-btn modal-close" onClick={onClose} aria-label={t('close')} title={t('close')}><Icon name="close" /></button>
        </div>
        <p className="rules-goal">
          {tr('Compra países, completa regiones, perfora pozos y cobra alquiler a quien caiga en ellos. Cada jugador empieza con {m}.', 'Buy countries, complete regions, drill wells and charge rent to whoever lands on them. Everyone starts with {m}.', { m: m(L.startingCash) })}{' '}
          <b>{tr('Gana el último que no se arruina.', 'The last player not bankrupt wins.')}</b>
        </p>
        <div className="rules-grid">
          {sections.map((s) => (
            <section key={s.h}>
              <h3><span aria-hidden>{s.icon}</span> {s.h}</h3>
              <ul className="rules-list">
                {s.items.map((it) => (
                  <li key={it.b}>{it.icon}<span><b>{it.b}</b>{colon(lang)}{it.t}</span></li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}
