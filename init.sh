#!/usr/bin/env bash
# Arranque y verificación estándar de AntifragileAI.
# Ejecuta el gate (typecheck, lint, test) de forma no bloqueante: nunca arranca
# servidores ni procesos de larga duración.
set -euo pipefail

cd "$(dirname "$0")"

echo "Repository: $(pwd)"

if ! command -v node >/dev/null 2>&1 || ! command -v npm >/dev/null 2>&1; then
  echo "ERROR: se necesitan node y npm (Node 22, npm 10)." >&2
  exit 1
fi
echo "node: $(node --version)"
echo "npm:  $(npm --version)"

if [ ! -d node_modules ]; then
  echo ""
  echo "==> node_modules no existe: npm ci"
  npm ci
fi

echo ""
echo "==> npm run typecheck"
npm run typecheck

echo ""
echo "==> npm run lint"
npm run lint

echo ""
echo "==> npm test"
npm test

echo ""
echo "OK: typecheck, lint y test pasan."
echo "Siguiente paso manual (no lo ejecuta este script): npx expo start"
