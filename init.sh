#!/usr/bin/env bash
# Arranque y verificación estándar de AntifragileAI.
# Ejecuta el gate (integridad del harness, typecheck, lint, test) de forma no
# bloqueante: nunca arranca servidores ni procesos de larga duración.
set -euo pipefail

cd "$(dirname "$0")"

echo "Repository: $(pwd)"
echo "Branch:     $(git rev-parse --abbrev-ref HEAD 2>/dev/null || echo '(sin git)')"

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
elif [ package-lock.json -nt node_modules/.package-lock.json ]; then
  # Tras un merge o un cambio de rama/worktree que toca dependencias.
  echo ""
  echo "==> package-lock.json es más reciente que node_modules: npm ci"
  npm ci
fi

echo ""
echo "==> feature_list.json"
node scripts/check-feature-list.mjs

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
echo "OK: feature_list.json, typecheck, lint y test pasan."
echo "Siguiente paso manual (no lo ejecuta este script): npx expo start"
