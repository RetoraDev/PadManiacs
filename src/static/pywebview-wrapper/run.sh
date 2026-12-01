#!/usr/bin/env bash
set -euo pipefail

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
VENV_DIR="$APP_DIR/venv"
VENV_PY="$VENV_DIR/bin/python"

log() { printf '[run] %s\n' "$*"; }
warn() { printf '[run] WARNING: %s\n' "$*" >&2; }
fail() { printf '[run] ERROR: %s\n' "$*" >&2; exit 1; }

[ -f "$APP_DIR/main.py" ] || fail "main.py not found in $APP_DIR"

find_python() {
  local candidate
  for candidate in python3 python; do
    if command -v "$candidate" >/dev/null 2>&1; then
      if "$candidate" -c 'import sys; raise SystemExit(0 if sys.version_info >= (3,8) else 1)' >/dev/null 2>&1; then
        command -v "$candidate"
        return 0
      fi
    fi
  done
  return 1
}

if [ ! -x "$VENV_PY" ]; then
  log "Virtual environment not found. Bootstrapping..."
  PYTHON_BIN="$(find_python || true)"
  [ -n "$PYTHON_BIN" ] || fail "Python 3.8+ not found. Install python3."
  if ! "$PYTHON_BIN" -m venv "$VENV_DIR"; then
    warn "python -m venv failed. On Debian/Ubuntu you may need: sudo apt install python3-venv"
    fail "Could not create virtual environment"
  fi
  VENV_PY="$VENV_DIR/bin/python"
fi

# Ensure dependencies exist in venv (handles first run or broken venv)
if ! "$VENV_PY" -c "import webview" >/dev/null 2>&1; then
  log "Installing requirements in isolated venv"
  "$VENV_PY" -m pip install --upgrade pip setuptools wheel
  "$VENV_PY" -m pip install --upgrade -r "$APP_DIR/requirements.txt"
fi

# Don't force a backend on every distro; let pywebview auto-detect unless user set it.
# If user sets PYWEBVIEW_GUI, respect it.
if [ -n "${PYWEBVIEW_GUI:-}" ]; then
  export PYWEBVIEW_GUI
fi

# Optional software GL fallback for problematic drivers/VMs
if [ "${PYWEBVIEW_SOFTWARE_GL:-0}" = "1" ]; then
  export LIBGL_ALWAYS_SOFTWARE=1
fi

cd "$APP_DIR"
exec "$VENV_PY" "$APP_DIR/main.py" "$@"