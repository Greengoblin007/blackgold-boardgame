import { ink } from './Landing';

/**
 * Un mensaje con los nombres de los jugadores en el color de su ficha («Ana paga 20 € a Bit»),
 * como en Hotel. Busca los nombres en el texto ya traducido (los más largos primero: «Jugador 10»
 * antes que «Jugador 1»).
 */
export function Named({ text, players }: { text: string; players: { name: string; color: string }[] }) {
  const named = players.filter((p) => p.name).sort((a, b) => b.name.length - a.name.length);
  // (En un solo <span>: los avisos grandes son columnas flex y cada trozo se iba a su renglón.)
  if (!named.length) return <span>{text}</span>;
  const re = new RegExp(`(${named.map((p) => p.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'g');
  return (
    <span>
      {text.split(re).map((part, i) => {
        const p = i % 2 ? named.find((x) => x.name === part) : null;
        return p ? <b key={i} className="pname" style={{ color: ink(p.color) }}>{part}</b> : part;
      })}
    </span>
  );
}
