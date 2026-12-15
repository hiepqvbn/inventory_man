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
exec .venv/bin/python -m uvicorn backend.main:app --host 127.0.0.1 --port "${INVENTORY_PORT:-8787}"
