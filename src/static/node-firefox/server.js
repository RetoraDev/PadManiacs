#!/usr/bin/env node

/**
 * PadManiacs Node+Firefox localhost wrapper.
 * Serves www/ and exposes a local bridge API for FS and exit.
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn, spawnSync } = require('child_process');

const APP_DIR = __dirname;
const WWW_DIR = path.join(APP_DIR, 'www');
const DATA_DIR = path.join(APP_DIR, 'data');
const PROFILE_DIR = path.join(APP_DIR, '.firefox-profile');
const HOST = process.env.PM_HOST || '127.0.0.1';
const PORT = Number(process.env.PM_PORT || 4173);
const BASE_URL = `http://${HOST}:${PORT}`;

let firefoxProcess = null;

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(PROFILE_DIR, { recursive: true });

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.opus': 'audio/ogg',
  '.wav': 'audio/wav',
  '.flac': 'audio/flac',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.sm': 'text/plain; charset=utf-8',
  '.ssc': 'text/plain; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.lrc': 'text/plain; charset=utf-8'
};

function log(...args) { console.log('[node-firefox]', ...args); }
function warn(...args) { console.warn('[node-firefox]', ...args); }

function safeDataPath(relPath = '') {
  const raw = String(relPath || '').replace(/\\/g, '/').replace(/^\/+/, '');
  const resolved = path.resolve(DATA_DIR, raw);
  if (resolved !== DATA_DIR && !resolved.startsWith(DATA_DIR + path.sep)) {
    throw new Error('Path escapes data directory');
  }
  return resolved;
}

function relDataPath(absPath) {
  const rel = path.relative(DATA_DIR, absPath).replace(/\\/g, '/');
  return rel === '.' ? '' : rel;
}

function statEntry(absPath) {
  let st;
  try { st = fs.statSync(absPath); } catch (e) {
    return { name: path.basename(absPath), path: relDataPath(absPath), missing: true, isDirectory: false, isFile: false };
  }
  const isDir = st.isDirectory();
  return {
    name: path.basename(absPath),
    path: relDataPath(absPath),
    isDirectory: isDir,
    isFile: st.isFile(),
    size: isDir ? 0 : st.size,
    modified: Math.floor(st.mtimeMs)
  };
}

function ensureDir(p) { fs.mkdirSync(p, { recursive: true }); }

async function readBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  return Buffer.concat(chunks);
}

async function readJson(req) {
  const buf = await readBody(req);
  if (!buf.length) return {};
  try { return JSON.parse(buf.toString('utf8')); }
  catch (e) { throw new Error('Invalid JSON body'); }
}

function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store'
  });
  res.end(body);
}

function sendText(res, status, text, type = 'text/plain; charset=utf-8') {
  res.writeHead(status, { 'Content-Type': type, 'Content-Length': Buffer.byteLength(text) });
  res.end(text);
}

function firefoxCandidates() {
  const env = process.env.FIREFOX_BIN || process.env.FIREFOX;
  const list = [];
  if (env) list.push(env);
  if (process.platform === 'win32') {
    list.push('C:\\Program Files\\Mozilla Firefox\\firefox.exe');
    list.push('C:\\Program Files (x86)\\Mozilla Firefox\\firefox.exe');
  } else if (process.platform === 'darwin') {
    list.push('/Applications/Firefox.app/Contents/MacOS/firefox');
  } else {
    list.push('firefox', 'firefox-esr', 'firefox-developer-edition');
  }
  return list;
}

function findFirefox() {
  for (const c of firefoxCandidates()) {
    if (!c) continue;
    if (c.includes(path.sep) && fs.existsSync(c)) return c;
    const r = spawnSync('sh', ['-lc', `command -v ${JSON.stringify(c)}`], { encoding: 'utf8' });
    if (r.status === 0 && r.stdout.trim()) return r.stdout.trim().split(/\n/)[0];
    // Windows cmd fallback
    const r2 = spawnSync('where', [c], { encoding: 'utf8' });
    if (r2.status === 0 && r2.stdout.trim()) return r2.stdout.trim().split(/\r?\n/)[0];
  }
  return null;
}

function launchFirefox() {
  const firefox = findFirefox();
  const url = `${BASE_URL}/`;
  if (!firefox) {
    warn('Firefox not found. Open manually:', url);
    return null;
  }
  fs.mkdirSync(PROFILE_DIR, { recursive: true });
  // App/profile mode: dedicated profile. Avoid --no-remote here; on many Linux setups
  // it conflicts with an already-running Firefox instance/profile state.
  const args = ['--new-instance', '--profile', PROFILE_DIR, url];
  log('Launching Firefox:', firefox, args.join(' '));
  const child = spawn(firefox, args, { detached: true, stdio: 'ignore' });
  child.on('error', err => warn('Failed to launch Firefox:', err.message));
  child.unref();
  firefoxProcess = child;
  return child;
}

async function handleApi(req, res, urlObj) {
  const p = urlObj.pathname;
  const method = req.method || 'GET';
  try {
    if (method === 'GET' && p === '/__pm__/ping') {
      return sendJson(res, 200, { ok: true, platform: 'node-firefox', dataDir: 'data' });
    }

    if (method === 'POST' && p === '/__pm__/exit') {
      sendJson(res, 200, { ok: true });
      setTimeout(() => {
        if (firefoxProcess && !firefoxProcess.killed) {
          try { firefoxProcess.kill('SIGTERM'); }
          catch (e) { warn('Failed to stop Firefox:', e.message); }
        }
        process.exit(0);
      }, 100);
      return;
    }

    // FS API
    if (method === 'POST' && p === '/__pm__/fs/exists') {
      const { path: rp = '' } = await readJson(req);
      return sendJson(res, 200, { ok: true, result: fs.existsSync(safeDataPath(rp)) });
    }
    if (method === 'POST' && p === '/__pm__/fs/mkdir') {
      const { path: rp = '', parents = true } = await readJson(req);
      fs.mkdirSync(safeDataPath(rp), { recursive: !!parents });
      return sendJson(res, 200, { ok: true, result: true });
    }
    if (method === 'POST' && p === '/__pm__/fs/readdir') {
      const { path: rp = '' } = await readJson(req);
      const abs = safeDataPath(rp);
      if (!fs.existsSync(abs)) return sendJson(res, 200, { ok: true, result: [] });
      const st = fs.statSync(abs);
      if (!st.isDirectory()) throw new Error('Not a directory');
      const items = fs.readdirSync(abs).map(name => statEntry(path.join(abs, name)))
        .sort((a, b) => (a.isDirectory === b.isDirectory ? a.name.localeCompare(b.name) : (a.isDirectory ? -1 : 1)));
      return sendJson(res, 200, { ok: true, result: items });
    }
    if (method === 'POST' && p === '/__pm__/fs/stat') {
      const { path: rp = '' } = await readJson(req);
      const abs = safeDataPath(rp);
      if (!fs.existsSync(abs)) return sendJson(res, 404, { ok: false, error: 'Not found' });
      const st = fs.statSync(abs);
      return sendJson(res, 200, { ok: true, result: {
        path: relDataPath(abs), isDirectory: st.isDirectory(), isFile: st.isFile(), size: st.isDirectory() ? 0 : st.size, modified: Math.floor(st.mtimeMs), mode: st.mode & 0o777
      }});
    }
    if (method === 'POST' && p === '/__pm__/fs/read_text') {
      const { path: rp = '', encoding = 'utf8' } = await readJson(req);
      const abs = safeDataPath(rp);
      const data = fs.readFileSync(abs, { encoding: encoding || 'utf8' });
      return sendJson(res, 200, { ok: true, result: data });
    }
    if (method === 'POST' && p === '/__pm__/fs/read_binary') {
      const { path: rp = '' } = await readJson(req);
      const abs = safeDataPath(rp);
      const data = fs.readFileSync(abs);
      return sendJson(res, 200, { ok: true, result: data.toString('base64') });
    }
    if (method === 'POST' && p === '/__pm__/fs/write_text') {
      const { path: rp = '', content = '', encoding = 'utf8' } = await readJson(req);
      const abs = safeDataPath(rp);
      ensureDir(path.dirname(abs));
      fs.writeFileSync(abs, String(content), { encoding: encoding || 'utf8' });
      return sendJson(res, 200, { ok: true, result: true });
    }
    if (method === 'POST' && p === '/__pm__/fs/write_binary') {
      const { path: rp = '', dataBase64 = '' } = await readJson(req);
      const abs = safeDataPath(rp);
      ensureDir(path.dirname(abs));
      fs.writeFileSync(abs, Buffer.from(String(dataBase64), 'base64'));
      return sendJson(res, 200, { ok: true, result: true });
    }
    if (method === 'POST' && p === '/__pm__/fs/remove') {
      const { path: rp = '', recursive = false } = await readJson(req);
      const abs = safeDataPath(rp);
      if (!fs.existsSync(abs)) return sendJson(res, 200, { ok: true, result: false });
      fs.rmSync(abs, { recursive: !!recursive, force: true });
      return sendJson(res, 200, { ok: true, result: true });
    }
    if (method === 'POST' && p === '/__pm__/fs/rename') {
      const { src = '', dst = '' } = await readJson(req);
      const a = safeDataPath(src); const b = safeDataPath(dst);
      ensureDir(path.dirname(b));
      fs.renameSync(a, b);
      return sendJson(res, 200, { ok: true, result: true });
    }
    if (method === 'POST' && p === '/__pm__/fs/copy') {
      const { src = '', dst = '' } = await readJson(req);
      const a = safeDataPath(src); const b = safeDataPath(dst);
      ensureDir(path.dirname(b));
      const st = fs.statSync(a);
      if (st.isDirectory()) fs.cpSync(a, b, { recursive: true, force: true });
      else fs.copyFileSync(a, b);
      return sendJson(res, 200, { ok: true, result: true });
    }

    return sendJson(res, 404, { ok: false, error: 'Unknown API endpoint' });
  } catch (e) {
    const status = /Not found/i.test(e.message) ? 404 : 400;
    return sendJson(res, status, { ok: false, error: e.message || String(e) });
  }
}

function serveDataFile(req, res, urlObj) {
  let rel;
  try { rel = decodeURIComponent(urlObj.pathname.slice('/__pmdata__/'.length)); }
  catch (e) { return sendText(res, 400, 'Bad request'); }
  let abs;
  try { abs = safeDataPath(rel); }
  catch (e) { return sendText(res, 403, 'Forbidden'); }
  if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) {
    return sendText(res, 404, 'Not found');
  }
  const ext = path.extname(abs).toLowerCase();
  const type = MIME[ext] || 'application/octet-stream';
  res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-cache' });
  if (req.method === 'HEAD') return res.end();
  fs.createReadStream(abs).pipe(res);
}

function serveStatic(req, res, urlObj) {
  let reqPath = decodeURIComponent(urlObj.pathname || '/');
  if (reqPath === '/') reqPath = '/index.html';
  const clean = path.normalize(reqPath).replace(/^([/\\])+/, '');
  const abs = path.resolve(WWW_DIR, clean);
  if (abs !== WWW_DIR && !abs.startsWith(WWW_DIR + path.sep)) {
    return sendText(res, 403, 'Forbidden');
  }
  let filePath = abs;
  if (fs.existsSync(filePath) && fs.statSync(filePath).isDirectory()) {
    filePath = path.join(filePath, 'index.html');
  }
  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    return sendText(res, 404, 'Not found');
  }
  const ext = path.extname(filePath).toLowerCase();
  const type = MIME[ext] || 'application/octet-stream';
  if (ext === '.html') {
    const bridgeScript = `<script>window.__PM_NODE_FIREFOX__ = true; window.__PM_NODE_FIREFOX_API__ = window.location.origin + '/__pm__';</script>`;
    let html = fs.readFileSync(filePath, 'utf8');
    html = html.includes('</head>')
      ? html.replace('</head>', `  ${bridgeScript}\n</head>`)
      : bridgeScript + html;
    res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-cache' });
    return res.end(html);
  }
  res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-cache' });
  fs.createReadStream(filePath).pipe(res);
}

const server = http.createServer(async (req, res) => {
  const urlObj = new URL(req.url || '/', BASE_URL);
  if (urlObj.pathname.startsWith('/__pm__/') || urlObj.pathname === '/__pm__') {
    return handleApi(req, res, urlObj);
  }
  if (urlObj.pathname.startsWith('/__pmdata__/')) {
    return serveDataFile(req, res, urlObj);
  }
  return serveStatic(req, res, urlObj);
});

server.listen(PORT, HOST, () => {
  log(`Serving ${WWW_DIR}`);
  log(`Data dir ${DATA_DIR}`);
  log(`Listening at ${BASE_URL}`);
  if (process.argv.includes('--no-browser')) return;
  launchFirefox();
});
