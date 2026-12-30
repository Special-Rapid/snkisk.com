#!/usr/bin/env bash
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"

.github/quality/node_modules/.bin/tsc -p .github/quality/tsconfig.json
npm ci --ignore-scripts --no-audit --no-fund

node_modules/.bin/tsc -b
node_modules/.bin/tsc -p tsconfig.declarations.json
node_modules/.bin/tsc -p tsconfig.qa.json
node_modules/.bin/tsc -p tsconfig.profile.json
