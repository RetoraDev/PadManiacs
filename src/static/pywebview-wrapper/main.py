#!/usr/bin/env python3
"""PadManiacs pywebview Linux wrapper."""

from __future__ import annotations

import argparse
import os
import sys
from pathlib import Path

import webview

from bridge import PadManiacsApi

try:
    webview.settings['ALLOW_FILE_URLS'] = True
except Exception:
    pass


def resolve_app_dir() -> Path:
    return Path(__file__).resolve().parent


def resolve_www_index(app_dir: Path) -> str:
    index_path = app_dir / "www" / "index.html"
    return index_path.resolve().as_uri()


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="PadManiacs Linux wrapper")
    parser.add_argument("--debug", action="store_true", help="Enable pywebview debug/devtools when supported")
    parser.add_argument("--width", type=int, default=769, help="Window width")
    parser.add_argument("--height", type=int, default=448, help="Window height")
    parser.add_argument("--title", default="PadManiacs", help="Window title")
    return parser.parse_args()


def main() -> int:
    args = parse_args()
    app_dir = resolve_app_dir()
    os.chdir(app_dir)

    www_index = app_dir / "www" / "index.html"
    if not www_index.exists():
        print(f"Missing {www_index}. Place game files in www/.", file=sys.stderr)
        return 1

    api = PadManiacsApi(app_dir=app_dir)
    window = webview.create_window(
        args.title,
        url=resolve_www_index(app_dir),
        js_api=api,
        width=args.width,
        height=args.height,
        resizable=True,
        text_select=False,
    )
    api.set_window(window)

    webview.start(debug=args.debug, gui=None)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
