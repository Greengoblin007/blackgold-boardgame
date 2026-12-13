// Tests de navegador (Playwright): los flujos principales, de verdad, en Chrome.
//   npm run e2e
// La partida local va contra el servidor de desarrollo de Vite (con window.__solares para
// preparar situaciones); la online, contra el servidor de salas con plazos cortos.

import { defineConfig } from '@playwright/test';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const LOCAL = 'http://localhost:5174';
export const ONLINE = 'http://localhost:3010';

export default defineConfig({
  testDir: 'e2e',
  testMatch: '*.e2e.ts',
  timeout: 60_000,
  fullyParallel: true,
  reporter: 'list',
  use: { channel: 'chrome', headless: true, locale: 'es-ES', viewport: { width: 1440, height: 900 } },
  webServer: [
    { command: 'npx vite --port 5174 --strictPort', url: LOCAL, reuseExistingServer: false },
    {
      // (Compila la web, que es lo que sirve el servidor de salas.)
      command: 'npm run build && npx tsx server/index.ts',
      url: ONLINE,
      reuseExistingServer: false,
      timeout: 120_000,
      env: { PORT: '3010', SOLARES_TURN_MS: '4000', SOLARES_AWAY_MS: '3000', SOLARES_ROOMS_FILE: join(tmpdir(), `solares-e2e-${process.pid}.json`) },
    },
  ],
});
