# PadManiacs Node+Firefox Wrapper (Linux)

Runs PadManiacs in Firefox (app/profile mode) while a local Node.js server provides static files and a localhost bridge for filesystem, external URL opening, and app exit.

## Layout
- `server.js`: HTTP server + localhost bridge + Firefox launcher
- `www/`: game files (copied by build system)
- `data/`: writable sandboxed data directory
- `.firefox-profile/`: created at runtime for Firefox app/profile mode

## Run
```bash
node server.js
```

Optional:
```bash
PM_HOST=127.0.0.1 PM_PORT=4173 FIREFOX_BIN=/usr/bin/firefox node server.js
```

## Bridge
- Base: `http://127.0.0.1:<port>/__pm__/`
- FS: `/fs/exists|mkdir|readdir|stat|read_text|read_binary|write_text|write_binary|remove|rename|copy`
- App: `/open_external`, `/exit`, `/ping`

Filesystem paths are sandboxed to `data/`.
Data files are also served over HTTP at `http://127.0.0.1:<port>/__pmdata__/<path>`.
