#!/usr/bin/env bash
set -euo pipefail

echo "Repository: $(pwd)"
echo "Harness status: pre-bootstrap"
echo "La app Expo todavía no está inicializada."
echo "Siguiente paso: implementar la feature 'bootstrap-expo-app' de feature_list.json."
echo ""
echo "Comandos previstos tras el bootstrap (sustituir este script por la variante real):"
echo "  instalar:   npm ci"
echo "  verificar:  npm run typecheck && npm run lint && npm test"
echo "  arrancar:   npx expo start"

if command -v node >/dev/null 2>&1; then
  echo "node: $(node --version)"
else
  echo "AVISO: node no está instalado; será necesario para el bootstrap."
fi
