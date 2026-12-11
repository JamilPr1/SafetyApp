#!/bin/sh
set -eu
cd frontend
node -v
corepack enable
corepack prepare yarn@1.22.22 --activate
yarn install --frozen-lockfile
yarn expo export --platform web
node ./scripts/inject-adsense.js
