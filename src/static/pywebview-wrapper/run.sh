#!/usr/bin/env bash
set -euo pipefail
APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
VENV_DIR="$APP_DIR/venv"

if [ ! -f "$APP_DIR/main.py" ]; then
    echo "ERROR: main.py not found in $APP_DIR" >&2
    exit 1
fi
if [ ! -x "$VENV_DIR/bin/python" ]; then
    echo "ERROR: venv missing; run ./install.sh first" >&2
    exit 1
fi

export PYWEBVIEW_GUI="${PYWEBVIEW_GUI:-gtk}"
if [ "${PYWEBVIEW_SOFTWARE_GL:-0}" = "1" ]; then
    export LIBGL_ALWAYS_SOFTWARE=1
fi

exec "$VENV_DIR/bin/python" "$APP_DIR/main.py" "$@"
