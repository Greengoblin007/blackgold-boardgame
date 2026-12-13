// Charla de los jugadores IA del modo online (como en Hotel): comentan lo que pasa en la
// partida, reaccionan con algún emoji y contestan en el chat, en español y en inglés.
// La estrategia está en src/engine/ai.ts.

import { getBoard } from '../src/boards';
import { ownsGroup, type Action, type GameState } from '../src/engine/engine';
import type { ChatText } from '../src/net/protocol';
import { LANGS, fill, phrase } from '../src/i18n/langs';
import { money } from '../src/ui/format';

const pick = <T>(a: T[]): T => a[Math.floor(Math.random() * a.length)];
const chance = (p: number) => Math.random() < p;

/** Una frase al azar, en todos los idiomas (con sus datos: `{who}`, o `{m}` para dinero). Se
 *  escribe aquí en español e inglés; los demás idiomas, de sus tablas (src/i18n/locales). */
function say(pairs: [string, string][], G: GameState | null, p: { who?: string; m?: number; sq?: number } = {}): ChatText {
  const [es, en] = pick(pairs);
  return Object.fromEntries(LANGS.map((lang) => [lang, fill(phrase(lang, es, en), {
    who: p.who ?? '',
    m: p.m !== undefined && G ? money(getBoard(G.board, lang), p.m, lang) : '',
    // (La casilla, con su nombre en cada idioma.)
    sq: p.sq !== undefined && p.sq >= 0 && G ? getBoard(G.board, lang).squares[p.sq].name : '',
  })])) as ChatText;
}

const evs = (G: GameState) => (G.fx ?? []).filter((f) => f.t === 'ev');
const rentPaid = (G: GameState, from: number | null, to: number | null) =>
  (G.fx ?? []).reduce((s, f) => s + (f.t === 'money' && (from === null || f.from === from) && (to === null || f.to === to) && typeof f.from === 'number' && typeof f.to === 'number' ? f.amount : 0), 0);

/** Grupos de color completos de `p`. */
const fullGroups = (G: GameState, p: number) => {
  const B = getBoard(G.board);
  return Object.keys(B.groupSquares).filter((g) => ownsGroup(G, B, p, g));
};

/** Frase de la IA `me` ante lo que acaba de pasar (o null si se calla). */
export function comment(prev: GameState, next: GameState, actor: number, action: Action, me: number): ChatText | null {
  const who = next.players[actor]?.name ?? '';
  const k = new Set(evs(next).map((f) => f.t === 'ev' && f.k));

  if (next.phase.t === 'over' && prev.phase.t !== 'over') {
    return next.winner === me
      ? say([['¡He ganado! 🏆 Buena partida a todos.', 'I won! 🏆 Good game, everyone.'], ['Victoria robótica 🤖🏆. ¡Gracias por jugar!', 'Robot victory 🤖🏆. Thanks for playing!']], next)
      : say([['¡Enhorabuena! Bien jugado 👏', 'Congratulations! Well played 👏'], ['Me has ganado… la próxima será mía 😤', 'You beat me… next one is mine 😤']], next);
  }
  if (next.players[me].out && !prev.players[me].out) {
    return say([['Me arruino… 💸 Ha sido un placer.', "I'm bankrupt… 💸 It's been a pleasure."], ['Sin dinero ni pozos. Me voy a la chatarrería 🤖💤', 'No money, no wells. Off to the scrapyard 🤖💤']], next);
  }
  // Alquileres: quien cobra lo celebra; quien paga mucho, se queja.
  if (k.has('rent')) {
    const got = rentPaid(next, null, me);
    const paid = rentPaid(next, me, null);
    if (got > 0) return chance(got >= 100 ? 0.8 : 0.4) ? say([['Gracias por la visita, {who} 😄', 'Thanks for visiting, {who} 😄'], ['¡Caja! 💰', 'Cha-ching! 💰'], ['Vuelva cuando quiera 🏠', 'Come back anytime 🏠']], next, { who }) : null;
    if (paid >= 100) return say([['¡Uf, qué caro! 😩', 'Ouch, that was expensive! 😩'], ['Esto me pasa por no mirar por dónde voy…', "That's what I get for not looking where I'm going…"], ['Apunta en la cuenta 💸', 'Put it on my tab 💸']], next);
  }
  if (k.has('toJail') && actor === me) return say([['¡Soy inocente! 👮', "I'm innocent! 👮"], ['Retenido en la aduana otra vez… 🙄', 'Held at customs again… 🙄']], next);
  // Grupo completo (comprando, en subasta o con un trato).
  const newGroup = fullGroups(next, me).length > fullGroups(prev, me).length;
  if (newGroup) return say([['¡Región completa! Ahora, a perforar 🛢️', 'Region complete! Time to drill 🛢️'], ['Ya tengo toda la región 😎', 'I own the whole region now 😎']], next);
  if (k.has('buildHotel') && actor === me) return say([['¡Mi refinería! 🏭 Pasad sin miedo…', 'My refinery! 🏭 Come on in…'], ['Refinería lista. Ya podéis ir rezando 😈', 'Refinery ready. Start praying 😈']], next);
  if (action.t === 'buy' && actor === me && chance(0.5)) {
    const sq = next.holdings.findIndex((h, i) => h.owner === me && prev.holdings[i].owner !== me);
    return say([['Me quedo {sq} 😊', "I'll take {sq} 😊"], ['Buena inversión, creo 🤔', 'Good investment, I think 🤔']], next, { sq });
  }
  if (action.t === 'acceptTrade' && actor === me) return say([['Trato hecho 🤝', "It's a deal 🤝"], ['Encantado de hacer negocios 😄', 'A pleasure doing business 😄']], next);
  if (action.t === 'rejectTrade' && actor === me && chance(0.7)) return say([['No, gracias 🙅', 'No, thanks 🙅'], ['Tendrás que mejorar esa oferta 😏', "You'll have to do better than that 😏"]], next);
  if (k.has('auctionStart') && actor !== me && chance(0.4)) return say([['A ver cuánto pujáis 👀', "Let's see your bids 👀"], ['¡Subasta! Esto se pone interesante 🔨', 'Auction! This is getting interesting 🔨']], next);
  return null;
}

/** Emoji con el que reacciona la IA `me` (o null): sobre todo a los alquileres caros. */
export function reactEmoji(prev: GameState, next: GameState, actor: number, me: number): string | null {
  if (next.phase.t === 'over' && prev.phase.t !== 'over') return next.winner === me ? '🎉' : '👏';
  const k = new Set(evs(next).map((f) => f.t === 'ev' && f.k));
  if (k.has('rent')) {
    const got = rentPaid(next, null, me), paid = rentPaid(next, me, null), all = rentPaid(next, actor, null);
    if (paid > 0) return paid >= 200 ? '😱' : chance(0.3) ? '💸' : null;
    if (got > 0) return chance(got >= 200 ? 0.8 : 0.4) ? pick(['🎉', '💸']) : null;
    return all >= 300 && chance(0.5) ? '😂' : null;
  }
  if (k.has('toJail') && actor === me) return chance(0.5) ? '😡' : null;
  return null;
}

/** Respuesta de la IA a un mensaje de chat de otro jugador (o null). */
export function reply(text: string, fromName: string, me: number, G: GameState | null): ChatText | null {
  const t = text.toLowerCase();
  const cash = G?.players[me]?.cash;
  if (/\b(hola|buenas|hey|saludos|hello|hi)\b/.test(t)) return say([['¡Hola, {who}! 👋', 'Hi, {who}! 👋'], ['¡Buenas! ¿Listo para perder? 😄', 'Hey! Ready to lose? 😄'], ['Hola hola 🤖', 'Hello hello 🤖']], G, { who: fromName });
  if (/(cómo|como) (estás|estas|vas|va)|how are you/.test(t)) return say([['¡Engrasado y listo! ⚙️', 'Oiled and ready! ⚙️'], ['Bien, contando billetes 💵', 'Fine, counting notes 💵'], ['Mejor cuando me pagas alquiler 😏', 'Better when you pay me rent 😏']], G);
  if (/(dinero|pasta|billetes|cuánto tienes|cuanto tienes|money|cash)/.test(t) && cash !== undefined) {
    return say([['Tengo {m}… pero no te lo pienso prestar 😜', "I have {m}… but I'm not lending it to you 😜"]], G, { m: cash });
  }
  if (/(bien jugado|gg|buena partida|good game|well played)/.test(t)) return say([['¡Igualmente! 🤝', 'You too! 🤝'], ['Gracias, ha estado reñido', 'Thanks, it was close']], G);
  if (/(trato|cambio|intercambi|trade|deal|swap)/.test(t)) return say([['Hazme una oferta y la miro 🧐', "Make me an offer and I'll look at it 🧐"], ['Todo tiene un precio 😏', 'Everything has a price 😏']], G);
  if (/(trampa|tramposo|hacker|cheat)/.test(t)) return say([['Yo solo tiro los dados, lo juro 🎲😇', 'I just roll the dice, I swear 🎲😇']], G);
  if (/(bot|\bia\b|robot|máquina|maquina|\bai\b)/.test(t)) return say([['Soy una IA, sí, pero con sentimientos 🥲', "I'm an AI, yes, but with feelings 🥲"], ['Bip bup. Digo… ¡hola! 🤖', 'Beep boop. I mean… hi! 🤖']], G);
  if (/\?\s*$/.test(t)) return say([['Mmm… buena pregunta 🤔', 'Hmm… good question 🤔'], ['Ni idea, yo solo sé comprar petróleo', 'No idea, I only know how to buy oil'], ['Pregúntale a los dados 🎲', 'Ask the dice 🎲']], G);
  if (/(jaja|jeje|xd|haha|lol|😂|🤣)/.test(t)) return chance(0.6) ? say([['😄', '😄'], ['Jajaja', 'Hahaha'], ['🤖😂', '🤖😂']], G) : null;
  return chance(0.35)
    ? say([['Ajá 🙂', 'Uh-huh 🙂'], ['Si tú lo dices…', 'If you say so…'], ['Concéntrate en el tablero 😄', 'Focus on the board 😄'], ['¡Venga, que te toca pronto!', 'Come on, your turn is soon!']], G)
    : null;
}
