#!/usr/bin/env bash
# Local development helper for BackPlane.
#
#   scripts/dev.sh start    run API (nodemon) + web (vite) on the local database, creating an empty one if there's none
#   scripts/dev.sh check    backend check + frontend tests + frontend build
#   scripts/dev.sh demo     add the demo sites (several devices, converters) to the running app
#
# The database is $BACKPLANE_DB_PATH (default $BACKPLANE_DEV_DIR/backplane.sqlite, dev dir
# ~/.local/share/backplane-dev). Delete it, with the API stopped, to start again from an empty one.
set -euo pipefail

APP="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"          # backplane/
DEV_DIR="${BACKPLANE_DEV_DIR:-$HOME/.local/share/backplane-dev}"
API_PORT="${API_PORT:-3031}"
WEB_PORT="${WEB_PORT:-5191}"
mkdir -p "$DEV_DIR" && chmod 700 "$DEV_DIR"
export BACKPLANE_DB_PATH="${BACKPLANE_DB_PATH:-$DEV_DIR/backplane.sqlite}"
# Encryption key for stored secrets (created with the database). Keep it: without it the stored secrets can't be read.
export BACKPLANE_SECRET_KEY_FILE="${BACKPLANE_SECRET_KEY_FILE:-$DEV_DIR/secret.key}"

case "${1:-}" in
  start)
    # The API creates an empty database if there's none. Vite serves the web app, so the API doesn't.
    export BACKPLANE_PORT="$API_PORT" BACKPLANE_WEB_DIR=""
    cleanup() { kill -TERM $(jobs -p) 2>/dev/null || true; wait; }
    trap cleanup EXIT INT TERM
    (cd "$APP/backend" && npx nodemon --signal SIGTERM) &
    (cd "$APP/frontend" && BACKPLANE_API_TARGET="http://127.0.0.1:$API_PORT" npx vite --host 127.0.0.1 --port "$WEB_PORT" --strictPort) &
    wait
    ;;
  check)
    (cd "$APP/backend" && npm run -s check)
    (cd "$APP/frontend" && npx vitest run)
    (cd "$APP" && npm run -s build:frontend)
    ;;
  demo)
    node "$APP/scripts/demo-sites.mjs" "http://127.0.0.1:$API_PORT/api"
    ;;
  *)
    sed -n '2,8p' "$0" | sed 's/^# \{0,1\}//'
    exit 2
    ;;
esac
