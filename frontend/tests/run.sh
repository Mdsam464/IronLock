#!/usr/bin/env bash
# Runner: compile trial-analytics.ts + run the Node validation script.
set -euo pipefail
cd "$(dirname "$0")/.."
./node_modules/.bin/tsc -p tests/tsconfig.test.json || true   # emit-on-error
node --test tests/trial-analytics.test.js
