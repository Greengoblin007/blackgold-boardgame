// Los flujos principales de la partida, en el navegador de verdad.

import { expect, test, type Page } from '@playwright/test';
import type { Board } from '../src/boards/types';
import type { GameState } from '../src/engine/engine';
import { LOCAL, ONLINE } from '../playwright.config';

type Hook = { G: GameState; B: Board; set: (G: GameState) => void };

/** Empieza una partida local tú contra una IA, en el modo pedido y sin consejos (salvo que se pidan). */
async function localGame(page: Page, { mode = 'paused', tips = false } = {}) {
  await page.addInitScript(([mode, tips]) => {
    if (sessionStorage.getItem('e2e')) return; // (solo la primera vez: las recargas conservan lo guardado)
    sessionStorage.setItem('e2e', '1');
    localStorage.clear();
    localStorage.setItem('solares.mode', mode as string);
    localStorage.setItem('solares.speed', 'fast');
    localStorage.setItem('solares.introSeen', '1');
    if (!tips) localStorage.setItem('solares.tips', '["all"]');
  }, [mode, tips] as const);
  await page.goto(LOCAL);
  await page.getByRole('button', { name: /Jugar ya/ }).click();
  await expect(page.locator('.board-col .board')).toBeVisible();
}

/** Prepara una situación a mano (solo en desarrollo: window.__solares). */
const prepare = (page: Page, f: (h: Hook) => GameState) =>
  page.evaluate(`(() => { const h = window.__solares; const G = (${f.toString()})(h); h.set(G); })()`);

test('consejo de primera partida, y la partida sigue tras recargar', async ({ page }) => {
  await localGame(page, { tips: true });
  await expect(page.locator('.tip-bubble')).toContainText('pulsa los dados');
  await page.getByRole('button', { name: 'Entendido' }).click();
  await expect(page.locator('.tip-bubble')).toHaveCount(0);
  await page.locator('[data-ghost="roll"]').click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { __solares: Hook }).__solares.G.seq)).toBeGreaterThan(1);
  await page.reload();
  await page.getByRole('button', { name: /Continuar partida/ }).click();
  await expect(page.locator('.board-col .board')).toBeVisible();
  // (El consejo ya visto no vuelve a salir.)
  await expect(page.locator('.tip-bubble', { hasText: 'pulsa los dados' })).toHaveCount(0);
});

test('comprar pagando con billetes en la bandeja', async ({ page }) => {
  await localGame(page);
  const sq = await page.evaluate(() => (window as unknown as { __solares: Hook }).__solares.B.squares.findIndex((s) => s.kind === 'property'));
  await prepare(page, (h) => {
    const G = { ...structuredClone(h.G), turn: 0, trade: null, fx: [], seq: h.G.seq + 1 } as GameState;
    const i = h.B.squares.findIndex((s) => s.kind === 'property');
    G.players[0].pos = i;
    G.phase = { t: 'buy', sq: i };
    return G;
  });
  await page.locator('[data-ghost="buy"]').click();
  const tray = page.locator('.pay-tray');
  await expect(tray).toBeVisible();
  await tray.getByRole('button', { name: 'Propuesta del juego' }).click();
  await tray.getByRole('button', { name: 'PAGAR' }).click();
  await expect(tray).toHaveCount(0);
  await expect.poll(() => page.evaluate((i) => (window as unknown as { __solares: Hook }).__solares.G.holdings[i].owner, sq)).toBe(0);
});

test('el dinero de la banca hay que recogerlo antes de seguir', async ({ page }) => {
  await localGame(page);
  await prepare(page, (h) => {
    const G = { ...structuredClone(h.G), phase: { t: 'end' }, turn: 0, trade: null, seq: h.G.seq + 1 } as GameState;
    G.players[0].cash += 200;
    G.players[0].notes['100'] = (G.players[0].notes['100'] ?? 0) + 2;
    G.fx = [{ t: 'money', from: null, to: 0, amount: 200, notes: { '100': 2 } }];
    return G;
  });
  const pickup = page.locator('.pickup');
  await expect(pickup).toContainText('200');
  await expect(page.locator('[data-ghost="end"]')).toBeDisabled();
  await pickup.dispatchEvent('pointerdown');
  await expect(pickup).toHaveCount(0);
  await expect(page.locator('[data-ghost="end"]')).toBeEnabled();
});

test('se ve a la IA construir: su puntero abre la ficha del país', async ({ page }) => {
  await localGame(page);
  await prepare(page, (h) => {
    // Le toca a la IA (asiento 1), con toda la primera región y dinero: construirá.
    const G = { ...structuredClone(h.G), phase: { t: 'roll' }, turn: 1, trade: null, fx: [], seq: h.G.seq + 1 } as GameState;
    const g = Object.keys(h.B.groupSquares).find((k) => h.B.squares[h.B.groupSquares[k][0]].kind === 'property')!;
    for (const i of h.B.groupSquares[g]) G.holdings[i].owner = 1;
    return G;
  });
  // (La ficha la abre el puntero de la IA en la casilla del tablero de verdad, no en el del fondo.)
  await expect(page.locator('.modal [data-ghost="build"]')).toBeVisible({ timeout: 8000 });
  await expect(page.locator('.ghost-cursor.on')).toBeVisible();
});

test('el rótulo de «¡Tu turno!» no vuelve a salir', async ({ page }) => {
  await localGame(page);
  const turn = (h: Hook) => {
    const G = { ...structuredClone(h.G), phase: { t: 'roll' }, turn: 0, trade: null, seq: h.G.seq + 1 } as GameState;
    G.fx = [{ t: 'ev', k: 'turn', p: 0 }];
    return G;
  };
  // Un rótulo, otra jugada enseguida (antes cancelaba su retirada), y otro rótulo más tarde.
  await prepare(page, turn);
  await page.waitForTimeout(300);
  await prepare(page, (h) => ({ ...structuredClone(h.G), seq: h.G.seq + 1, fx: [] }) as GameState);
  await page.waitForTimeout(800);
  await prepare(page, turn);
  await expect(page.locator('.stamp')).toHaveCount(1);
  // (Inclinado al azar, como en Hotel: entre 2° y 7° a un lado o al otro.)
  const tilt = parseFloat(await page.locator('.stamp').evaluate((e) => getComputedStyle(e).getPropertyValue('--t')));
  expect(Math.abs(tilt)).toBeGreaterThanOrEqual(2);
  expect(Math.abs(tilt)).toBeLessThanOrEqual(7);
  if (process.env.SHOT) { await page.waitForTimeout(400); await page.screenshot({ path: process.env.SHOT }); }
  // Cuando se va el segundo, no reaparece el primero.
  await expect(page.locator('.stamp')).toHaveCount(0, { timeout: 5000 });
  await page.waitForTimeout(600);
  await expect(page.locator('.stamp')).toHaveCount(0);
});

test('con una partida local a medias, empezar otra pregunta; abandonar la descarta', async ({ page }) => {
  // (Las preguntas, en una ventana del juego: no con confirm(), que hay navegadores que lo cierran solos.)
  page.on('dialog', () => { throw new Error('confirm() del navegador'); });
  await localGame(page);
  await page.getByRole('button', { name: 'Menú' }).click();
  // Empezar otra: pregunta (y si dices que no, no se pierde la guardada).
  await page.getByRole('button', { name: /Jugar ya/ }).click();
  const box = page.locator('.confirm-box');
  await expect(box).toContainText('partida guardada sin terminar');
  await box.getByRole('button', { name: 'Cancelar' }).click();
  await expect(box).toHaveCount(0);
  await expect(page.locator('.quick-play.resume')).toBeVisible();
  // Seguir con ella y abandonar: vuelve al menú y ya no se puede continuar.
  await page.locator('.quick-play.resume').click();
  await page.locator('.leave-btn').click();
  await box.getByRole('button', { name: 'Sí' }).click();
  await expect(page.locator('.quick-play').first()).toBeVisible();
  await expect(page.locator('.quick-play.resume')).toHaveCount(0);
  // Sin partida guardada, empezar no pregunta.
  await page.getByRole('button', { name: /Jugar ya/ }).click();
  await expect(page.locator('.board-col .board')).toBeVisible();
  await expect(box).toHaveCount(0);
});

test('al empezar, el rótulo del turno sale para la tirada de quién empieza', async ({ page }) => {
  await localGame(page);
  await expect(page.locator('.stamp')).toHaveText('Turno de Jugador 1');
  await expect(page.getByRole('button', { name: /Tirar los dados/ }).first()).toBeVisible();
});

test('si no tiras, el rótulo del turno vuelve cada 10 s', async ({ page }) => {
  await localGame(page);
  await expect(page.locator('.stamp')).toHaveText('Turno de Jugador 1');
  await expect(page.locator('.stamp')).toHaveCount(0, { timeout: 5000 });
  await page.waitForTimeout(6000);
  await expect(page.locator('.stamp')).toHaveCount(0);
  await expect(page.locator('.stamp')).toHaveText('Turno de Jugador 1', { timeout: 6000 });
});

test('los rótulos salen en fila, sin taparse', async ({ page }) => {
  await localGame(page);
  await expect(page.locator('.stamp')).toHaveCount(0, { timeout: 5000 }); // (el del principio)
  // A la aduana y, enseguida, el turno: antes el segundo tapaba al primero al momento.
  await prepare(page, (h) => {
    const G = { ...structuredClone(h.G), phase: { t: 'roll' }, turn: 0, trade: null, seq: h.G.seq + 1 } as GameState;
    G.fx = [{ t: 'move', p: 0, from: G.players[0].pos, to: G.players[0].pos, how: 'jump' }, { t: 'ev', k: 'toJail', p: 0 }, { t: 'ev', k: 'turn', p: 0 }];
    return G;
  });
  await expect(page.locator('.stamp')).toHaveText('¡A la aduana!');
  await page.waitForTimeout(600);
  await expect(page.locator('.stamp')).toHaveText('¡A la aduana!');
  await expect(page.locator('.stamp')).toHaveText('Turno de Jugador 1', { timeout: 4000 });
  await expect(page.locator('.stamp')).toHaveCount(1);
});

test('la IA recoge con su puntero lo que le paga la banca', async ({ page }) => {
  await localGame(page);
  await prepare(page, (h) => {
    // Le toca a la IA (asiento 1) y la banca le paga 200 (como al pasar por la salida).
    const G = { ...structuredClone(h.G), phase: { t: 'end' }, turn: 1, trade: null, seq: h.G.seq + 1 } as GameState;
    G.players[1].cash += 200;
    G.players[1].notes['100'] = (G.players[1].notes['100'] ?? 0) + 2;
    G.fx = [{ t: 'money', from: null, to: 1, amount: 200, notes: { '100': 2 } }];
    return G;
  });
  const pickup = page.locator('.pickup.theirs');
  await expect(pickup).toBeVisible();
  // Nadie lo toca: el puntero de la IA va hasta los billetes y se los lleva.
  await expect(page.locator('.ghost-cursor.on')).toBeVisible();
  await expect(pickup).toHaveCount(0, { timeout: 8000 });
});

test('la IA paga el alquiler entregando sus billetes uno a uno (modo pausado)', async ({ page }) => {
  await localGame(page);
  const before = await page.evaluate(() => (window as unknown as { __solares: Hook }).__solares.G.players[0].cash);
  await prepare(page, (h) => {
    // La IA (asiento 1) ha caído en un país tuyo y te debe 180 de alquiler.
    const G = { ...structuredClone(h.G), turn: 1, trade: null, fx: [], seq: h.G.seq + 1 } as GameState;
    G.phase = { t: 'pay', debt: { debtor: 1, items: [{ to: 0, amount: 180 }] }, resume: { k: 'land' } };
    return G;
  });
  // Se abre su bandeja (de solo mirar) y su puntero va entregando billetes hasta pagar.
  const tray = page.locator('.pay-tray.spectating');
  await expect(tray).toBeVisible();
  await expect(tray).toContainText('paga');
  await expect(tray.locator('.pay-hand .pay-note').first()).toBeVisible({ timeout: 6000 });
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
  await expect(tray).toHaveCount(0, { timeout: 15000 });
  await expect.poll(() => page.evaluate(() => (window as unknown as { __solares: Hook }).__solares.G.players[0].cash)).toBeGreaterThanOrEqual(before + 180);
});

test('la IA salda una deuda contigo: pulsa Pagar y entrega sus billetes uno a uno', async ({ page }) => {
  await localGame(page);
  await prepare(page, (h) => {
    // La IA (asiento 1) te debe 155 de alquiler, ya con dinero para pagarlo (tras vender un pozo).
    const G = { ...structuredClone(h.G), turn: 1, trade: null, fx: [], seq: h.G.seq + 1 } as GameState;
    G.phase = { t: 'debt', debts: [{ debtor: 1, items: [{ to: 0, amount: 155 }] }], resume: { k: 'land' } };
    return G;
  });
  const tray = page.locator('.pay-tray.spectating');
  await expect(tray).toBeVisible({ timeout: 8000 });
  await expect(tray.locator('.pay-hand .pay-note').first()).toBeVisible({ timeout: 6000 });
  await expect(tray).toHaveCount(0, { timeout: 15000 });
  await expect.poll(() => page.evaluate(() => (window as unknown as { __solares: Hook }).__solares.G.phase.t)).not.toBe('debt');
});

test('tarjeta «cada jugador te paga» (modo pausado): la IA te paga con sus billetes', async ({ page }) => {
  await localGame(page);
  const before = await page.evaluate(() => (window as unknown as { __solares: Hook }).__solares.G.players[0].cash);
  await prepare(page, (h) => {
    const G = { ...structuredClone(h.G), turn: 0, trade: null, fx: [], seq: h.G.seq + 1 } as GameState;
    G.decks.council = ['c07', ...G.decks.council.filter((x: string) => x !== 'c07')];
    G.phase = { t: 'draw', deck: 'council' };
    return G;
  });
  await page.locator('[data-ghost="draw"]').click();
  const tray = page.locator('.pay-tray.spectating');
  await expect(tray).toBeVisible({ timeout: 15000 });
  await expect(tray).toHaveCount(0, { timeout: 15000 });
  await expect.poll(() => page.evaluate(() => (window as unknown as { __solares: Hook }).__solares.G.players[0].cash)).toBeGreaterThan(before);
});

test('la IA da el cambio a buen paso (más deprisa que un pago)', async ({ page }) => {
  await localGame(page);
  await prepare(page, (h) => {
    // La IA (asiento 1) te debe 7 de cambio, y los tiene justos (5 + 1 + 1).
    const G = { ...structuredClone(h.G), turn: 0, trade: null, fx: [], seq: h.G.seq + 1 } as GameState;
    G.phase = { t: 'change', by: 1, to: 0, amount: 7, resume: { t: 'end' } } as GameState['phase'];
    return G;
  });
  const tray = page.locator('.pay-tray.spectating');
  await expect(tray).toBeVisible({ timeout: 8000 });
  const t0 = Date.now();
  await expect(tray).toContainText('cambio');
  await expect(tray).toHaveCount(0, { timeout: 6000 });
  expect(Date.now() - t0).toBeLessThan(3500);
});

test('botón Construir: resalta los países donde puedes perforar', async ({ page }) => {
  await localGame(page);
  // Sin región completa, no sale.
  await expect(page.locator('[data-ghost="buildCta"]')).toHaveCount(0);
  const group = await page.evaluate(() => {
    const { B } = (window as unknown as { __solares: Hook }).__solares;
    return B.groupSquares[Object.keys(B.groupSquares).find((g) => B.squares[B.groupSquares[g][0]].kind === 'property')!];
  });
  await prepare(page, (h) => {
    const G = { ...structuredClone(h.G), phase: { t: 'roll' }, turn: 0, trade: null, fx: [], seq: h.G.seq + 1 } as GameState;
    const g = Object.keys(h.B.groupSquares).find((k) => h.B.squares[h.B.groupSquares[k][0]].kind === 'property')!;
    for (const i of h.B.groupSquares[g]) G.holdings[i].owner = 0;
    return G;
  });
  // Encima de «Tirar los dados» y más grande.
  const cta = await page.locator('[data-ghost="buildCta"]').boundingBox();
  const roll = await page.locator('.action-panel [data-ghost="roll"]').boundingBox();
  expect(cta!.y).toBeLessThan(roll!.y);
  expect(cta!.width).toBeGreaterThanOrEqual(roll!.width);
  if (process.env.SHOT) await page.locator('.action-panel').screenshot({ path: process.env.SHOT });
  await page.locator('[data-ghost="buildCta"]').click();
  await expect(page.locator('.board-col .sq.build-target')).toHaveCount(group.length);
  await page.locator('.board-col .sq.build-target').first().click();
  await expect(page.locator('.modal [data-ghost="build"]')).toBeEnabled();
  await expect(page.locator('.board-col .sq.build-target')).toHaveCount(0);
});

test('construir una casa y colocarla en su calle', async ({ page }) => {
  await localGame(page);
  const sq = await page.evaluate(() => {
    const { B } = (window as unknown as { __solares: Hook }).__solares;
    return B.groupSquares[Object.keys(B.groupSquares).find((g) => B.squares[B.groupSquares[g][0]].kind === 'property')!][0];
  });
  await prepare(page, (h) => {
    // Te toca tirar (Jugador 1, el asiento 0), con todo un barrio tuyo.
    const G = { ...structuredClone(h.G), phase: { t: 'roll' }, turn: 0, trade: null, fx: [], seq: h.G.seq + 1 } as GameState;
    const g = Object.keys(h.B.groupSquares).find((k) => h.B.squares[h.B.groupSquares[k][0]].kind === 'property')!;
    for (const i of h.B.groupSquares[g]) G.holdings[i].owner = 0;
    return G;
  });
  await page.locator(`.board-col [data-ghost="sq-${sq}"]`).click();
  await page.getByRole('button', { name: /^Construir/ }).click();
  const tray = page.locator('.pay-tray');
  await tray.getByRole('button', { name: 'Propuesta del juego' }).click();
  await tray.getByRole('button', { name: 'PAGAR' }).click();
  // La casa sale sobre la banca: un toque en la calle y va a su sitio.
  await expect(page.locator('.place-piece')).toBeVisible();
  await page.locator(`.board-col [data-ghost="sq-${sq}"]`).click();
  await expect(page.locator('.place-piece')).toHaveCount(0);
  await expect(page.locator(`.board-col [data-ghost="sq-${sq}"] .bld`)).toHaveCount(1);
});

test('robar tarjeta pulsando el mazo (modo pausado)', async ({ page }) => {
  await localGame(page);
  await prepare(page, (h) => {
    const G = { ...structuredClone(h.G), turn: 0, trade: null, fx: [], seq: h.G.seq + 1 } as GameState;
    const deck = Object.keys(h.G.decks)[0];
    G.phase = { t: 'draw', deck };
    return G;
  });
  const deck = page.locator('.deck-stack.due.can');
  await expect(deck).toBeVisible();
  await deck.click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { __solares: Hook }).__solares.G.phase.t)).not.toBe('draw');
});

test('resumen al acabar la partida', async ({ page }) => {
  await localGame(page);
  await prepare(page, (h) => {
    const G = { ...structuredClone(h.G), phase: { t: 'over' }, winner: 0, fx: [], seq: h.G.seq + 1 } as GameState;
    G.players[1].out = true;
    G.stats!.worth.push([1700, 0]);
    return G;
  });
  const summary = page.locator('.summary');
  await expect(summary).toContainText('Resumen de la partida');
  await expect(summary.locator('.summary-rank li').first()).toContainText('Jugador 1');
  await expect(summary.locator('polyline')).toHaveCount(2);
});

test('móvil: la barra arriba del todo y nada se sale por los lados', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await localGame(page);
  const head = page.locator('.top-head .side-head');
  await expect(head).toBeVisible();
  const box = (await head.boundingBox())!;
  expect(box.y).toBeLessThan(20);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  for (const b of await head.locator('button').all()) expect((await b.boundingBox())!.x + (await b.boundingBox())!.width).toBeLessThanOrEqual(375);
});

test('online: la IA sustituye a quien no juega, hasta que vuelve', async ({ page }) => {
  test.setTimeout(150_000); // (tres plazos de 4 s, más los turnos de la IA con sus animaciones)
  await page.addInitScript(() => {
    localStorage.setItem('solares.introSeen', '1');
    localStorage.setItem('solares.tips', '["all"]');
  });
  await page.goto(ONLINE);
  await page.getByPlaceholder('Tu nombre').fill('Prueba');
  await page.getByRole('button', { name: /Crear sala/ }).click();
  await expect(page.getByText(/Pasa este código/)).toBeVisible(); // (ya en la sala de espera)
  await page.getByRole('button', { name: /Añadir IA/ }).click();
  await page.getByRole('button', { name: 'Empezar' }).click();
  // Sin jugar: a la tercera jugada que hace la IA por ti, se queda tu asiento.
  const banner = page.locator('.away-banner');
  await expect(banner).toBeVisible({ timeout: 120_000 });
  await expect(page.locator('.player-card').first()).toContainText('IA en su lugar');
  await banner.getByRole('button', { name: /He vuelto/ }).click();
  await expect(banner).toHaveCount(0);
  await expect(page.locator('.chat-msg.system').last()).toContainText('ha vuelto');
});

test('online: si alguien no está conectado al empezar, la IA juega por él', async ({ page, browser }) => {
  test.setTimeout(60_000);
  const intro = () => { localStorage.setItem('solares.introSeen', '1'); localStorage.setItem('solares.tips', '["all"]'); };
  await page.addInitScript(intro);
  await page.goto(ONLINE);
  await page.getByPlaceholder('Tu nombre').fill('Anfitrión');
  await page.getByRole('button', { name: /Crear sala/ }).click();
  await expect(page.getByText(/Pasa este código/)).toBeVisible();
  const code = (await page.locator('h1').first().innerText()).replace(/\s/g, '');
  // Entra otra persona y cierra la pestaña antes de empezar.
  const other = await browser.newContext();
  const p2 = await other.newPage();
  await p2.addInitScript(intro);
  await p2.goto(ONLINE);
  await p2.getByPlaceholder('Tu nombre').fill('Invitada');
  await p2.getByPlaceholder('Código de sala').fill(code);
  await p2.getByRole('button', { name: 'Unirse', exact: true }).last().click();
  await expect(page.getByText('Invitada')).toBeVisible();
  await other.close();
  await page.getByRole('button', { name: 'Empezar' }).click();
  await expect(page.locator('.player-card', { hasText: 'Invitada' })).toContainText('IA en su lugar', { timeout: 15_000 });
});

test('online: quien abandona deja su asiento a la IA, con su dinero, y la partida sigue', async ({ page, browser }) => {
  test.setTimeout(60_000);
  const intro = () => { localStorage.setItem('solares.introSeen', '1'); localStorage.setItem('solares.tips', '["all"]'); };
  await page.addInitScript(intro);
  await page.goto(ONLINE);
  await page.getByPlaceholder('Tu nombre').fill('Anfitrión');
  await page.getByRole('button', { name: /Crear sala/ }).click();
  await expect(page.getByText(/Pasa este código/)).toBeVisible();
  const code = (await page.locator('h1').first().innerText()).replace(/\s/g, '');
  const other = await browser.newContext();
  const p2 = await other.newPage();
  await p2.addInitScript(intro);
  await p2.goto(ONLINE);
  await p2.getByPlaceholder('Tu nombre').fill('Invitada');
  await p2.getByPlaceholder('Código de sala').fill(code);
  await p2.getByRole('button', { name: 'Unirse', exact: true }).last().click();
  await expect(page.getByText('Invitada')).toBeVisible();
  await page.getByRole('button', { name: 'Empezar' }).click();
  const card = p2.locator('.player-card', { hasText: 'Anfitrión' });
  await expect(card).toBeVisible();
  const cash = await card.locator('.count').first().innerText();
  // Abandona: pregunta en la ventana del juego, y vuelve al menú.
  await page.locator('.leave-btn').click();
  await page.locator('.confirm-box').getByRole('button', { name: 'Sí' }).click();
  await expect(page.getByRole('button', { name: /Crear sala/ })).toBeVisible();
  // Para los demás: la IA en su asiento, con el mismo dinero, y el aviso en el chat.
  await expect(card).toContainText('🤖');
  expect(await card.locator('.count').first().innerText()).toBe(cash);
  await expect(p2.locator('.chat-msg.system').last()).toContainText('abandona la partida');
  await other.close();
});


test('la partida terminada se apunta en el historial de la portada', async ({ page }) => {
  await localGame(page);
  await prepare(page, (h) => {
    const G = { ...structuredClone(h.G), trade: null, fx: [], seq: h.G.seq + 1 } as GameState;
    G.players[1].out = true;
    G.winner = 0;
    G.phase = { t: 'over' };
    return G;
  });
  await expect(page.locator('.summary')).toBeVisible();
  await page.goto(LOCAL);
  await page.getByRole('button', { name: /Historial y estadísticas/ }).click();
  const box = page.locator('.modal-box.history');
  await expect(box.locator('.history-table tbody tr')).toHaveCount(2);
  await expect(box.locator('.history-games li')).toHaveCount(1);
  await expect(box.locator('.history-games .won')).toContainText('Jugador 1');
  // Borrar pide confirmación (en la ventana del juego) y deja el historial vacío.
  await box.getByRole('button', { name: 'Borrar historial' }).click();
  await page.locator('.confirm-box').getByRole('button', { name: 'Sí' }).click();
  await expect(box).toContainText('Todavía no has terminado ninguna partida');
});
