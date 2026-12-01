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

echo "Installing $APP_NAME to $INSTALL_DIR"
mkdir -p "$INSTALL_DIR" "$DESKTOP_DIR" "$ICON_DIR"

# Copy wrapper + game files
if command -v rsync >/dev/null 2>&1; then
  rsync -a --delete --exclude '.git' --exclude '__pycache__' "$SCRIPT_DIR/" "$INSTALL_DIR/"
else
  rm -rf "$INSTALL_DIR"
  mkdir -p "$INSTALL_DIR"
  cp -a "$SCRIPT_DIR/." "$INSTALL_DIR/"
fi

# Python deps (user install)
if command -v python3 >/dev/null 2>&1; then
  python3 -m pip install --user -r "$INSTALL_DIR/requirements.txt"
else
  echo "python3 not found" >&2
  exit 1
fi

if [ -f "$ICON_SRC" ]; then
  cp -f "$ICON_SRC" "$ICON_DST"
fi

cat > "$DESKTOP_FILE" <<EOF
[Desktop Entry]
Type=Application
Name=$APP_NAME
Comment=Pocket Pixel Art StepMania clone
Exec=python3 "$INSTALL_DIR/main.py"
Path=$INSTALL_DIR
Icon=$APP_ID
Terminal=false
Categories=Game;ArcadeGame;
StartupNotify=true
EOF

chmod +x "$INSTALL_DIR/main.py" "$INSTALL_DIR/install.sh" "$DESKTOP_FILE" || true

# XFCE desktop shortcut (best effort)
if [ -d "$HOME/Desktop" ]; then
  cp -f "$DESKTOP_FILE" "$HOME/Desktop/$APP_ID.desktop" || true
  chmod +x "$HOME/Desktop/$APP_ID.desktop" || true
fi

# GNOME registration hint: .desktop in ~/.local/share/applications is enough for app launchers
if command -v update-desktop-database >/dev/null 2>&1; then
  update-desktop-database "$DESKTOP_DIR" >/dev/null 2>&1 || true
fi

echo "Installed. Launch from app menu or: python3 \"$INSTALL_DIR/main.py\""
