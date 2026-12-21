#!/usr/bin/env bash
set -euo pipefail

PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP_DIR="$PROJECT_DIR/demo-site"
PYTHON="$APP_DIR/.venv/bin/python"
PORT="${PORT:-4173}"

if [[ -f "$PROJECT_DIR/.env" ]]; then
  set -a
  # shellcheck disable=SC1091
  source "$PROJECT_DIR/.env"
  set +a
fi

if [[ ! -x "$PYTHON" ]]; then
  echo "Creating the JobTrail Python environment..."
  python3 -m venv "$APP_DIR/.venv"
  "$APP_DIR/.venv/bin/pip" install -r "$APP_DIR/requirements.txt"
fi

echo "Starting JobTrail at http://127.0.0.1:$PORT"
exec "$PYTHON" "$APP_DIR/server.py" --host 127.0.0.1 --port "$PORT"
