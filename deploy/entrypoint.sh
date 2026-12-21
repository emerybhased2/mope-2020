#!/bin/sh
# One image, many services: SERVICE=web|master|account|regions|dashboard|game|game2020
set -e
cd "${APP_DIR:-/app}"
node deploy/check-env.mjs "${SERVICE:-}"
case "$SERVICE" in
  all)       exec node deploy/all.mjs ;;
  web)       exec node deploy/web.mjs ;;
  master)    exec node master-server/dist/src/main.js ;;
  account)   exec node account-server/dist/src/main.js ;;
  regions)   exec node region-manager/dist/src/main.js "${REGIONS_CONFIG:-/app/deploy/regions.docker.json}" ;;
  dashboard) exec node admin-dashboard/dist/src/main.js ;;
  game)      exec node server/dist/server/src/main.js ;;
  game2020)  exec node server/dist/server/src/p2020/main.js ;;   # the real 2020 client's protocol (PORT default 8020; NET_EVERY, MAX_PLAYERS, SEED)
  *) echo "set SERVICE to web|master|account|regions|dashboard|game|game2020" >&2; exit 2 ;;
esac
