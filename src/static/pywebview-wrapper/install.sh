#!/usr/bin/env bash
set -euo pipefail

APP_NAME="PadManiacs"
APP_ID="padmaniacs"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
INSTALL_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/$APP_ID"
DESKTOP_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/applications"
DESKTOP_FILE="$DESKTOP_DIR/$APP_ID.desktop"
ICON_SRC="$SCRIPT_DIR/www/icon.png"
ICON_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/icons/hicolor/256x256/apps"
ICON_DST="$ICON_DIR/$APP_ID.png"
VENV_DIR="$INSTALL_DIR/venv"

log() { printf '[install] %s\n' "$*"; }
warn() { printf '[install] WARNING: %s\n' "$*" >&2; }
fail() { printf '[install] ERROR: %s\n' "$*" >&2; exit 1; }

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

PYTHON_BIN="$(find_python || true)"
[ -n "$PYTHON_BIN" ] || fail "Python 3.8+ not found. Install python3 and try again."

log "Using Python: $PYTHON_BIN"
"$PYTHON_BIN" -c 'import sys; print("[install] Python version:", sys.version.split()[0])'

log "Installing $APP_NAME to $INSTALL_DIR"
mkdir -p "$INSTALL_DIR" "$DESKTOP_DIR" "$ICON_DIR"

# Copy wrapper + game files
if command -v rsync >/dev/null 2>&1; then
  rsync -a --delete \
    --exclude '.git' \
    --exclude '__pycache__' \
    --exclude 'venv' \
    --exclude '.venv' \
    --exclude '*.pyc' \
    "$SCRIPT_DIR/" "$INSTALL_DIR/"
else
  rm -rf "$INSTALL_DIR"
  mkdir -p "$INSTALL_DIR"
  cp -a "$SCRIPT_DIR/." "$INSTALL_DIR/"
  rm -rf "$INSTALL_DIR/venv" "$INSTALL_DIR/.venv" "$INSTALL_DIR/__pycache__"
fi

# Create isolated venv (pywebview should not be installed system/user-wide by this wrapper)
if [ ! -x "$VENV_DIR/bin/python" ]; then
  log "Creating virtual environment"
  if ! "$PYTHON_BIN" -m venv "$VENV_DIR"; then
    warn "python -m venv failed. On Debian/Ubuntu you may need: sudo apt install python3-venv"
    fail "Could not create virtual environment at $VENV_DIR"
  fi
fi

VENV_PY="$VENV_DIR/bin/python"
[ -x "$VENV_PY" ] || fail "Virtual environment Python missing: $VENV_PY"

log "Upgrading pip/setuptools/wheel in venv"
"$VENV_PY" -m pip install --upgrade pip setuptools wheel

log "Installing Python requirements in isolated venv"
"$VENV_PY" -m pip install --upgrade -r "$INSTALL_DIR/requirements.txt"

if [ -f "$ICON_SRC" ]; then
  cp -f "$ICON_SRC" "$ICON_DST"
fi

cat > "$DESKTOP_FILE" <<EOF
[Desktop Entry]
Type=Application
Name=$APP_NAME
Comment=Pocket Pixel Art StepMania clone
Exec="$INSTALL_DIR/run.sh"
Path=$INSTALL_DIR
Icon=$APP_ID
Terminal=false
Categories=Game;ArcadeGame;
StartupNotify=true
EOF

chmod +x "$INSTALL_DIR/main.py" "$INSTALL_DIR/install.sh" "$INSTALL_DIR/run.sh" "$DESKTOP_FILE" 2>/dev/null || true

# XFCE desktop shortcut (best effort)
if [ -d "$HOME/Desktop" ]; then
  cp -f "$DESKTOP_FILE" "$HOME/Desktop/$APP_ID.desktop" 2>/dev/null || true
  chmod +x "$HOME/Desktop/$APP_ID.desktop" 2>/dev/null || true
fi

# GNOME/desktop registration hint
if command -v update-desktop-database >/dev/null 2>&1; then
  update-desktop-database "$DESKTOP_DIR" >/dev/null 2>&1 || true
fi

cat <<EOF
[install] Done.
[install] Launch from app menu, or run:
  "$INSTALL_DIR/run.sh"
[install] Notes:
  - pywebview is installed inside an isolated venv: $VENV_DIR
  - On Linux, pywebview needs a GUI backend (GTK/Qt). Install one if startup fails:
    Debian/Ubuntu: python3-gi gir1.2-webkit2-4.1 (or 4.0) / PyQt5+QtWebEngine
    Arch/Fedora/openSUSE: equivalent python-gobject/webkit2gtk or QtWebEngine packages
EOF
