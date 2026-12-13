#!/usr/bin/env bash
# Arranca el juego en modo desarrollo: web en http://localhost:5173
# y servidor online (salas) en el puerto 3000.
set -euo pipefail
cd "$(dirname "$0")"

if [ ! -d node_modules ]; then
  echo "📦 Instalando dependencias..."
  npm install
fi

npm run server &
SERVER=$!
trap 'kill $SERVER 2>/dev/null' EXIT

echo "🎲 Abre http://localhost:5173"
npm run dev -- --strictPort
