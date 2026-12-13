import { useEffect, useRef } from 'react';
import type { Reaction } from './net';
import { sfx } from './sound';
import { reducedMotion } from './timing';

/**
 * Emojis de reacción que salen flotando desde la ficha de quien reacciona (y desde su
 * ficha en el tablero), como en Hotel. Web Animations API en una capa fija, como los billetes.
 */
export function ReactionLayer({ reactions }: { reactions: Reaction[] }) {
  const layer = useRef<HTMLDivElement>(null);
  const seen = useRef(reactions.length ? reactions[reactions.length - 1].id : 0);
  useEffect(() => {
    const fresh = reactions.filter((r) => r.id > seen.current);
    if (!fresh.length) return;
    seen.current = fresh[fresh.length - 1].id;
    fresh.forEach((r, i) => setTimeout(() => float(r), i * 150));
  }, [reactions]);

  function float(r: Reaction) {
    const host = layer.current;
    const card = document.querySelector(`.player-card[data-payee="${r.from}"]`)?.getBoundingClientRect();
    if (!host || !card) return;
    sfx.chat();
    const spots = [{ x: card.right - 40, y: card.top + 18 }];
    const token = document.querySelector(`.tk[data-player="${r.from}"] .token`)?.getBoundingClientRect();
    if (token) spots.push({ x: token.left + token.width / 2, y: token.top });
    for (const at of spots) {
      const el = document.createElement('div');
      el.className = 'reaction-fly';
      el.textContent = r.emoji;
      host.appendChild(el);
      const dx = (Math.random() - 0.5) * 50;
      // Con «menos movimiento», el emoji aparece y se desvanece sin volar.
      const anim = reducedMotion()
        ? el.animate(
            [
              { transform: `translate(${at.x}px, ${at.y}px) translate(-50%, -50%)`, opacity: 1 },
              { transform: `translate(${at.x}px, ${at.y}px) translate(-50%, -50%)`, opacity: 0 },
            ],
            { duration: 1400 },
          )
        : el.animate(
            [
              { transform: `translate(${at.x}px, ${at.y}px) translate(-50%, -50%) scale(0.3)`, opacity: 0 },
              { transform: `translate(${at.x}px, ${at.y - 20}px) translate(-50%, -50%) scale(1.4)`, opacity: 1, offset: 0.15 },
              { transform: `translate(${at.x + dx / 2}px, ${at.y - 60}px) translate(-50%, -50%) scale(1.1) rotate(-10deg)`, opacity: 1, offset: 0.55 },
              { transform: `translate(${at.x + dx}px, ${at.y - 120}px) translate(-50%, -50%) scale(1) rotate(8deg)`, opacity: 0 },
            ],
            { duration: 1800, easing: 'ease-out' },
          );
      anim.onfinish = () => el.remove();
      setTimeout(() => el.remove(), 2400);
    }
  }

  return <div ref={layer} className="reaction-layer" aria-hidden />;
}
