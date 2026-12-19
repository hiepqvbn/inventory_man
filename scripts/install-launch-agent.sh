#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
umask 077

project_dir=$(pwd -P)
runtime_dir="$HOME/Library/Application Support/Inventory"
label=local.inventory.server
domain="gui/$(id -u)"
service="$domain/$label"
agent_dir="$HOME/Library/LaunchAgents"
plist="$agent_dir/$label.plist"
inventory_host=${INVENTORY_HOST:-0.0.0.0}
inventory_port=${INVENTORY_PORT:-8787}

if [ ! -x .venv/bin/python ] || [ ! -f frontend/dist/index.html ]; then
  echo "Set up the Python environment and build the frontend before installing. See README.md." >&2
  exit 1
fi
if ! /bin/launchctl print "$domain" >/dev/null 2>&1; then
  echo "Install the Inventory LaunchAgent from the logged-in Mac account." >&2
  exit 1
fi
service_info=$(/bin/launchctl print "$service" 2>/dev/null) || service_info=
managed_pid=$(printf '%s\n' "$service_info" | /usr/bin/awk '$1 == "pid" && $2 == "=" {print $3; exit}')
listeners=$(/usr/sbin/lsof -t -nP -iTCP:"$inventory_port" -sTCP:LISTEN 2>/dev/null | /usr/bin/sort -u)
if [ -n "$listeners" ] && [ "$listeners" != "$managed_pid" ]; then
  echo "TCP port $inventory_port already has a listener. Stop it before installing Inventory." >&2
  exit 1
fi

mkdir -p "$agent_dir" "$runtime_dir"
candidate=$(mktemp "$plist.XXXXXX")
trap 'rm -f "$candidate"' EXIT

.venv/bin/python - "$candidate" "$project_dir" "$runtime_dir" "$label" "$inventory_host" "$inventory_port" <<'PLIST_PY'
import os
import plistlib
import sys
from pathlib import Path

destination, project, runtime, label, host, port = sys.argv[1:]
if not port.isascii() or not port.isdecimal() or not 1 <= int(port) <= 65535:
    raise SystemExit("INVENTORY_PORT must be between 1 and 65535.")

environment = {"INVENTORY_HOST": host, "INVENTORY_PORT": port}
if database := os.environ.get("INVENTORY_DB_PATH"):
    environment["INVENTORY_DB_PATH"] = str(Path(database).expanduser().resolve())

log = str(Path(runtime) / "launchd.log")
configuration = {
    "Label": label,
    "ProgramArguments": [str(Path(project) / "start.sh")],
    "WorkingDirectory": project,
    "EnvironmentVariables": environment,
    "RunAtLoad": True,
    "KeepAlive": True,
    "ThrottleInterval": 5,
    "StandardOutPath": log,
    "StandardErrorPath": log,
    "Umask": 0o077,
}
Path(destination).write_bytes(plistlib.dumps(configuration))
PLIST_PY

/usr/bin/plutil -lint "$candidate"
if [ -n "$service_info" ]; then
  if /usr/bin/cmp -s "$candidate" "$plist"; then
    echo "Inventory LaunchAgent is already installed."
    exit 0
  fi
  /bin/launchctl bootout "$service"
fi
mv -f "$candidate" "$plist"
/bin/launchctl enable "$service"
/bin/launchctl bootstrap "$domain" "$plist"
echo "Installed $service. Logs are in $runtime_dir/launchd.log."
