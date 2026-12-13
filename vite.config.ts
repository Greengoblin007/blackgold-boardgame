import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url)).replace(/\/$/, '');
const SERVER_PORT = process.env.SOLARES_SERVER_PORT ?? 3000;

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    // Solo en este ordenador: el servidor de desarrollo sirve cualquier archivo del proyecto.
    // Los demás entran por el servidor del juego (puerto 3000), que solo sirve la web compilada.
    host: 'localhost',
    // Y aun así, nunca lo que no es de la web: las salas guardadas (con los identificadores de
    // cada asiento), el servidor y la configuración.
    fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', ...['data', 'server', '.claude'].map((d) => `${here}/${d}/**`)] },
    // En desarrollo, el WebSocket del modo online y /api van al servidor (npm run server).
    proxy: {
      '/ws': { target: `ws://localhost:${SERVER_PORT}`, ws: true },
      '/api': { target: `http://localhost:${SERVER_PORT}` },
    },
  },
});
