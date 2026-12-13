// Exporta el favicon (public/favicon.svg) a public/favicon-32.png y public/apple-touch-icon.png (180 px).
// Uso: node scripts/make_favicon.mjs
import { chromium } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const svg = readFileSync(join(root, 'public/favicon.svg'), 'utf8');
const browser = await chromium.launch({ channel: 'chrome' });
// (El de iPhone, cuadrado: el sistema ya le redondea las esquinas.)
for (const [name, size, square] of [['favicon-32.png', 32, false], ['apple-touch-icon.png', 180, true]]) {
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  const art = square ? svg.replace('rx="14"', 'rx="0"') : svg;
  await page.setContent(`<style>html,body{margin:0;background:transparent}svg{display:block;width:${size}px;height:${size}px}</style>${art}`);
  await page.screenshot({ path: join(root, 'public', name), omitBackground: true });
  console.log('public/' + name);
}
await browser.close();
