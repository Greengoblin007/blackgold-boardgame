// Exporta el banner (scripts/banner.html) a banner/oro-negro-234x60.png y @2x, como el de Hotel.
// Uso: node scripts/make_banner.mjs
import { chromium } from '@playwright/test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const browser = await chromium.launch({ channel: 'chrome' });
for (const scale of [1, 2]) {
  const page = await browser.newPage({ deviceScaleFactor: scale, viewport: { width: 300, height: 100 } });
  await page.goto(pathToFileURL(join(root, 'scripts/banner.html')).href);
  await page.evaluate(() => document.fonts.ready);
  const name = `oro-negro-234x60${scale === 2 ? '@2x' : ''}.png`;
  await page.locator('#banner').screenshot({ path: join(root, 'banner', name), omitBackground: true });
  console.log('banner/' + name);
}
await browser.close();
