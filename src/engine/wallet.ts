// Billetes de cada jugador (como en Hotel). La banca tiene billetes ilimitados y hace de
// cambista. Los valores y el reparto inicial son del tablero (layout: denominations y
// startingNotes); aquí, `Notes` lleva cuántos billetes hay de cada valor ("500": 2…).

export type Notes = Record<string, number>;

export const emptyNotes = (denoms: number[]): Notes => Object.fromEntries(denoms.map((d) => [String(d), 0]));
export const total = (n: Notes) => Object.entries(n).reduce((s, [d, c]) => s + Number(d) * c, 0);
export const count = (n: Notes) => Object.values(n).reduce((s, c) => s + c, 0);

export function addNotes(a: Notes, b: Notes) {
  for (const [d, c] of Object.entries(b)) a[d] = (a[d] ?? 0) + c;
}

export function subNotes(a: Notes, b: Notes) {
  for (const [d, c] of Object.entries(b)) {
    a[d] = (a[d] ?? 0) - c;
    if (a[d] < 0) throw new Error('Billetes insuficientes');
  }
}

/** Lo que da la banca: de mayor a menor. */
export function breakdown(denoms: number[], amount: number): Notes {
  const r = emptyNotes(denoms);
  let rest = amount;
  for (const d of [...denoms].sort((a, b) => b - a)) {
    r[d] = Math.floor(rest / d);
    rest -= r[d] * d;
  }
  if (rest) throw new Error(`No se puede dar ${amount} con estos billetes`);
  return r;
}

/**
 * Billetes de `wallet` que suman al menos `amount`, pasándose lo mínimo (y, a igualdad, con
 * menos billetes). Si no llega, entrega todo.
 */
export function choosePayment(denoms: number[], wallet: Notes, amount: number): Notes {
  if (total(wallet) <= amount) return { ...wallet };
  // Nunca hace falta pasarse más que el billete más grande: basta con mirar hasta ahí.
  const max = Math.min(total(wallet), amount + Math.max(...denoms));
  // Por capas (una por valor): best[s] = composición con menos billetes que suma s.
  let best: (number[] | null)[] = new Array(max + 1).fill(null);
  best[0] = denoms.map(() => 0);
  denoms.forEach((d, k) => {
    const next: (number[] | null)[] = new Array(max + 1).fill(null);
    for (let s = 0; s <= max; s++) {
      const prev = best[s];
      if (!prev) continue;
      const used = prev.reduce((a, b) => a + b, 0);
      for (let c = 0; c <= (wallet[d] ?? 0) && s + c * d <= max; c++) {
        const cur = next[s + c * d];
        if (!cur || used + c < cur.reduce((a, b) => a + b, 0)) {
          const cand = prev.slice();
          cand[k] = c;
          next[s + c * d] = cand;
        }
      }
    }
    best = next;
  });
  for (let s = amount; s <= max; s++) {
    const b = best[s];
    if (b) return Object.fromEntries(denoms.map((d, k) => [String(d), b[k]]));
  }
  return { ...wallet };
}

/** Billetes de `wallet` que suman exactamente `amount`, o null. */
export function exact(denoms: number[], wallet: Notes, amount: number): Notes | null {
  const p = choosePayment(denoms, wallet, amount);
  return total(p) === amount ? p : null;
}
