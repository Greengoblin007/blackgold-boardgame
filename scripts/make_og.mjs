// La imagen de previsualización al compartir el enlace (public/og-cover.png, 1200×630).
// 1) Fotografía el tablero de una partida (en inglés) en el servidor de desarrollo (npm run dev,
//    puerto 5173) y lo guarda en banner/og-board.png; 2) exporta scripts/og.html.
// Uso: node scripts/make_og.mjs
import { chromium } from '@playwright/test';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const browser = await chromium.launch({ channel: 'chrome' });

const shot = await browser.newPage({ viewport: { width: 1500, height: 1100 }, deviceScaleFactor: 1 });
await shot.addInitScript(() => {
  localStorage.clear();
  Object.entries({ 'solares.lang': 'en', 'solares.introSeen': '1', 'solares.tips': '["all"]', 'solares.screen': 'normal' }).forEach(([k, v]) => localStorage.setItem(k, v));
});
await shot.goto(process.env.OG_URL ?? 'http://localhost:5173/');
await shot.locator('.quick-play').first().click();
const board = shot.locator('.board-col .board');
await board.waitFor();
await shot.waitForTimeout(2500); // (que terminen de entrar las fichas y los dados)
await board.screenshot({ path: join(root, 'banner/og-board.png') });
console.log('banner/og-board.png');

const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
await page.goto(pathToFileURL(join(root, 'scripts/og.html')).href);
await page.evaluate(() => document.fonts.ready);
await page.locator('#og').screenshot({ path: join(root, 'public/og-cover.png') });
console.log('public/og-cover.png');
await browser.close();
