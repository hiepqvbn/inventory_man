#!/bin/sh
set -eu
cd "$(dirname "$0")"
umask 077
if [ ! -x .venv/bin/python ]; then
  echo "Create the Python environment first. See README.md." >&2
  exit 1
fi
if [ ! -f frontend/dist/index.html ]; then
  echo "Build the frontend first with npm --prefix frontend run build." >&2
  exit 1
fi
inventory_host=${INVENTORY_HOST:-0.0.0.0}
inventory_port=${INVENTORY_PORT:-8787}
if [ -x /usr/sbin/lsof ] && /usr/sbin/lsof -nP -iTCP:"$inventory_port" -sTCP:LISTEN >/dev/null 2>&1; then
  echo "TCP port $inventory_port already has a listener. Use launchd to restart Inventory." >&2
  exit 1
fi
exec .venv/bin/python -m uvicorn backend.main:app --host "$inventory_host" --port "$inventory_port" --workers 1
