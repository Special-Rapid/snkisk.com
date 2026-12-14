#!/usr/bin/env bash
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"

npm ci --ignore-scripts --no-audit --no-fund

node_modules/.bin/tsc -b
node_modules/.bin/tsc -p tsconfig.declarations.json
node_modules/.bin/tsc -p tsconfig.qa.json
node_modules/.bin/tsc -p tsconfig.profile.json
