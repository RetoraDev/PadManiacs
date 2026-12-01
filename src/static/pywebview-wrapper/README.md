# PadManiacs pywebview Linux Wrapper

Minimal Linux wrapper for PadManiacs using `pywebview`.

## Layout
- `main.py`: launches `www/index.html` in pywebview
- `bridge.py`: native bridge API (filesystem sandboxed to `data/`, open external URL, exit)
- `www/`: game files (copied by build system)
- `data/`: runtime writable data directory
- `install.sh`: installs Python deps and registers a desktop entry

## Run locally (dev)
```bash
python3 -m pip install --user -r requirements.txt
python3 main.py
```

## Notes
- Bridge is exposed by pywebview as `window.pywebview.api` (when available).
- Filesystem methods are restricted to `data/`.
- This is a skeleton; game-side integration should detect pywebview and route FS/open/exit calls through the bridge.
