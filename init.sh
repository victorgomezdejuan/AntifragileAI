#!/usr/bin/env bash
# Standard startup and verification for AntifragileAI.
# Runs the gate (harness integrity, typecheck, lint, test) in a non-blocking
# way: it never starts servers or long-running processes.
set -euo pipefail

cd "$(dirname "$0")"

echo "Repository: $(pwd)"
echo "Branch:     $(git rev-parse --abbrev-ref HEAD 2>/dev/null || echo '(no git)')"

if ! command -v node >/dev/null 2>&1 || ! command -v npm >/dev/null 2>&1; then
  echo "ERROR: node and npm are required (Node 22, npm 10)." >&2
  exit 1
fi
echo "node: $(node --version)"
echo "npm:  $(npm --version)"

if [ ! -d node_modules ]; then
  echo ""
  echo "==> node_modules does not exist: npm ci"
  npm ci
elif [ package-lock.json -nt node_modules/.package-lock.json ]; then
  # After a merge or a branch/worktree switch that touches dependencies.
  echo ""
  echo "==> package-lock.json is newer than node_modules: npm ci"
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
echo "OK: feature_list.json, typecheck, lint and test pass."
echo "Next manual step (not run by this script): npx expo start"
