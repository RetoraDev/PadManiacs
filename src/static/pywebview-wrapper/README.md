# PadManiacs pywebview Linux Wrapper

Minimal Linux wrapper for PadManiacs using `pywebview`.

## Layout
- `main.py`: launches `www/index.html` in pywebview
- `bridge.py`: native bridge API (filesystem sandboxed to `data/`, open external URL, exit)
- `www/`: game files (copied by build system)
- `data/`: runtime writable data directory
- `install.sh`: installs app, creates isolated venv, registers desktop entry
- `run.sh`: runs app from isolated venv (bootstraps venv/deps if missing)

## Install (recommended)
```bash
chmod +x install.sh run.sh
./install.sh
```

This installs to `${XDG_DATA_HOME:-~/.local/share}/padmaniacs`, creates an isolated `venv`, installs `requirements.txt` into that venv, and registers a `.desktop` launcher.

## Run locally (without installing)
```bash
chmod +x run.sh
./run.sh
```

`run.sh` creates/uses `./venv` and installs dependencies there if needed.

## Linux backend notes
- `pywebview` needs a native webview backend (GTK/WebKit2GTK or Qt/QtWebEngine). The wrapper does not force a backend by default; set `PYWEBVIEW_GUI` if needed (e.g. `gtk`, `qt`).
- If `python -m venv` fails on Debian/Ubuntu, install `python3-venv`.
- Common backend packages (names vary by distro):
  - Debian/Ubuntu: `python3-gi`, `gir1.2-webkit2-4.1` (or `4.0`), or QtWebEngine/PyQt packages
  - Arch/Fedora/openSUSE: equivalent GObject/WebKit2GTK or QtWebEngine packages
- For problematic GPU/VM setups: `PYWEBVIEW_SOFTWARE_GL=1 ./run.sh`

## Bridge
- Exposed by pywebview as `window.pywebview.api` when available.
- Filesystem methods are restricted to `data/`.
- The bridge exposes `get_data_url`, letting JS build absolute `file://` URLs for data files.