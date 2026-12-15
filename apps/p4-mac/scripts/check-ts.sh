#!/bin/bash
# Checks the app's TypeScript, scripts/contents.ts, until it moves to Swift (the plan's F4): types with tsc
# (tsconfig.json: Node's type stripping, so no syntax that needs emitting) and lint and format with Biome (biome.json:
# apps/p4's linter settings, which keep `noExplicitAny`). Both come from the checkout's install (`npm ci
# --ignore-scripts` at the root); no workspace of its own.
#
#   scripts/check-ts.sh
set -euo pipefail
unset CDPATH
cd "$(dirname "$0")/.."
node ../../scripts/biome-check.mjs
../../node_modules/.bin/tsc -p tsconfig.json
