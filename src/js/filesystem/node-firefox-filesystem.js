/**
 * @class NodeFirefoxDirectoryEntry
 * @category File System Classes
 * @summary Cordova-like DirectoryEntry for Node+Firefox localhost wrapper
 * @constructor
 * @param {string} name - Directory name
 * @param {string} fullPath - Path relative to wrapper data directory
 * @param {NodeFirefoxFileSystem} fileSystem - Owning filesystem adapter
 */
class NodeFirefoxDirectoryEntry {
  constructor(name, fullPath, fileSystem) {
    this.isFile = false;
    this.isDirectory = true;
    this.name = name;
    this.fullPath = NodeFirefoxFileSystem.normalizePath(fullPath, true);
    this.filesystem = fileSystem;
    this.nativeURL = NodeFirefoxFileSystem.toDataUrl(this.fullPath, true);
  }

  createReader() {
    const fs = this.filesystem;
    const dirPath = this.fullPath;
    return {
      readEntries: async (successCallback, errorCallback) => {
        try {
          const items = await fs._call('fs/readdir', { path: dirPath });
          const entries = (items || []).map(stats => {
            const entryPath = NodeFirefoxFileSystem.normalizePath(stats.path, !!stats.isDirectory);
            const entryName = stats.name || FileTools.getFilename(entryPath);
            return stats.isDirectory
              ? new NodeFirefoxDirectoryEntry(entryName, entryPath, fs)
              : new NodeFirefoxFileEntry(entryName, entryPath, fs);
          });
          successCallback(entries);
        } catch (error) { errorCallback(error); }
      }
    };
  }

  getDirectory(path, options, successCallback, errorCallback) {
    const fs = this.filesystem;
    const targetPath = NodeFirefoxFileSystem.join(this.fullPath, path, true);
    (async () => {
      try {
        const exists = await fs._call('fs/exists', { path: targetPath });
        if (!exists) {
          if (options && options.create) await fs._call('fs/mkdir', { path: targetPath, parents: true });
          else throw new Error(`Directory not found: ${targetPath}`);
        }
        const stats = await fs._call('fs/stat', { path: targetPath });
        if (!stats.isDirectory) throw new Error(`Path is not a directory: ${targetPath}`);
        successCallback(new NodeFirefoxDirectoryEntry(FileTools.getFilename(targetPath) || targetPath, targetPath, fs));
      } catch (error) { errorCallback(error); }
    })();
  }

  getFile(path, options, successCallback, errorCallback) {
    const fs = this.filesystem;
    const targetPath = NodeFirefoxFileSystem.join(this.fullPath, path, false);
    (async () => {
      try {
        const exists = await fs._call('fs/exists', { path: targetPath });
        if (!exists) {
          if (options && options.create) {
            const parent = NodeFirefoxFileSystem.parentPath(targetPath);
            if (parent) await fs._call('fs/mkdir', { path: parent, parents: true });
            await fs._call('fs/write_text', { path: targetPath, content: '' });
          } else throw new Error(`File not found: ${targetPath}`);
        }
        const stats = await fs._call('fs/stat', { path: targetPath });
        if (!stats.isFile) throw new Error(`Path is not a file: ${targetPath}`);
        successCallback(new NodeFirefoxFileEntry(FileTools.getFilename(targetPath), targetPath, fs));
      } catch (error) { errorCallback(error); }
    })();
  }

  removeRecursively(successCallback, errorCallback) {
    (async () => {
      try {
        await this.filesystem._call('fs/remove', { path: this.fullPath, recursive: true });
        successCallback();
      } catch (error) { errorCallback(error); }
    })();
  }
}

/**
 * @class NodeFirefoxFileEntry
 * @category File System Classes
 * @summary Cordova-like FileEntry for Node+Firefox localhost wrapper
 * @constructor
 * @param {string} name - File name
 * @param {string} fullPath - Path relative to wrapper data directory
 * @param {NodeFirefoxFileSystem} fileSystem - Owning filesystem adapter
 */
class NodeFirefoxFileEntry {
  constructor(name, fullPath, fileSystem) {
    this.isFile = true;
    this.isDirectory = false;
    this.name = name;
    this.fullPath = NodeFirefoxFileSystem.normalizePath(fullPath, false);
    this.filesystem = fileSystem;
    this.nativeURL = NodeFirefoxFileSystem.toDataUrl(this.fullPath);
  }

  createWriter(successCallback, errorCallback) {
    try {
      const writer = {
        onwrite: null,
        onerror: null,
        write: async (data, onDone, onError) => {
          try {
            await NodeFirefoxFileSystem.writeData(this.filesystem, this.fullPath, data);
            if (onDone) onDone();
            if (typeof writer.onwrite === 'function') writer.onwrite();
          } catch (error) {
            if (onError) onError(error);
            else if (typeof writer.onerror === 'function') writer.onerror(error);
            else if (errorCallback) errorCallback(error);
          }
        }
      };
      successCallback(writer);
    } catch (error) { errorCallback(error); }
  }

  file(successCallback, errorCallback) {
    (async () => {
      try {
        const stats = await this.filesystem._call('fs/stat', { path: this.fullPath });
        successCallback({
          name: this.name,
          size: Number(stats.size || 0),
          type: FileTools.getMimeType(this.name),
          lastModified: stats.modified ? new Date(stats.modified) : new Date(),
          localURL: this.nativeURL,
          _path: this.fullPath,
          _nodeFirefox: true
        });
      } catch (error) { errorCallback(error); }
    })();
  }
}

/**
 * @class NodeFirefoxFileSystem
 * @category File System Classes
 * @summary File system adapter over localhost bridge for Node+Firefox wrapper
 * @features
 * Promise-based API matching CordovaFileSystem/NodeFileSystem
 * HTTP bridge calls to local Node server
 * Sandboxed to server data/ directory
 */
class NodeFirefoxFileSystem {
  constructor() {
    this.basePath = '';
    this.apiBase = NodeFirefoxFileSystem.getApiBase();
  }

  static getApiBase() {
    if (typeof window !== 'undefined' && window.__PM_NODE_FIREFOX_API__) return String(window.__PM_NODE_FIREFOX_API__);
    if (typeof location !== 'undefined' && /^https?:/i.test(location.origin)) return location.origin + '/__pm__';
    return 'http://127.0.0.1:4173/__pm__';
  }

  static getDataOrigin() {
    if (typeof window !== 'undefined' && window.__PM_NODE_FIREFOX_API__) {
      try { return new URL(window.__PM_NODE_FIREFOX_API__).origin; } catch (e) {}
    }
    if (typeof location !== 'undefined' && location.origin && /^https?:\/\//i.test(location.origin)) return location.origin;
    return 'http://127.0.0.1:4173';
  }

  static toDataUrl(path, isDirectory = false) {
    const raw = String(path == null ? '' : path).replace(/\\/g, '/').replace(/^\/+/, '');
    const trimmed = raw.replace(/\/+$/, '');
    const encoded = trimmed.split('/').map(encodeURIComponent).join('/');
    const suffix = ((isDirectory || /\/$/.test(raw)) && encoded) ? '/' : '';
    return NodeFirefoxFileSystem.getDataOrigin() + '/__pmdata__/' + encoded + suffix;
  }

  async _call(endpoint, payload = {}) {
    const url = this.apiBase.replace(/\/$/, '') + '/' + String(endpoint).replace(/^\//, '');
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    let json = null;
    try { json = await res.json(); } catch (e) {}
    if (!res.ok || !json || json.ok !== true) {
      throw new Error((json && json.error) ? json.error : `Bridge call failed: ${endpoint} (${res.status})`);
    }
    return json.result;
  }

  static normalizePath(path, isDirectory = false) {
    let p = String(path == null ? '' : path).replace(/\\/g, '/');
    p = p.replace(/^\/+/, '').replace(/\/+/g, '/');
    if (p === '.' || p === './') p = '';
    if (isDirectory) { if (p && !p.endsWith('/')) p += '/'; }
    else if (p.length > 1 && p.endsWith('/')) p = p.slice(0, -1);
    return p;
  }

  static join(base, child, childIsDirectory = false) {
    const b = NodeFirefoxFileSystem.normalizePath(base, true);
    let c = String(child == null ? '' : child).replace(/\\/g, '/').replace(/^\/+/, '').replace(/\/+/g, '/');
    return NodeFirefoxFileSystem.normalizePath((b + c).replace(/\/+/g, '/'), childIsDirectory);
  }

  static parentPath(path) {
    const p = NodeFirefoxFileSystem.normalizePath(path, false);
    const idx = p.lastIndexOf('/');
    return idx === -1 ? '' : p.slice(0, idx + 1);
  }

  static arrayBufferToBase64(buffer) {
    const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
    let binary = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    return btoa(binary);
  }

  static async blobToBase64(blob) {
    if (typeof blob.arrayBuffer === 'function') return NodeFirefoxFileSystem.arrayBufferToBase64(await blob.arrayBuffer());
    return await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => { try { resolve(FileTools.extractBase64(reader.result)); } catch (e) { reject(e); } };
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
  }

  static async writeData(fs, filePath, data) {
    const path = NodeFirefoxFileSystem.normalizePath(filePath, false);
    if (data == null) return await fs._call('fs/write_text', { path, content: '' });
    const isBlobLike = (typeof Blob !== 'undefined' && data instanceof Blob) || (data && typeof data === 'object' && Object.prototype.toString.call(data) === '[object Blob]');
    if (isBlobLike) return await fs._call('fs/write_binary', { path, dataBase64: await NodeFirefoxFileSystem.blobToBase64(data) });
    if (data instanceof ArrayBuffer) return await fs._call('fs/write_binary', { path, dataBase64: NodeFirefoxFileSystem.arrayBufferToBase64(data) });
    if (ArrayBuffer.isView && ArrayBuffer.isView(data)) {
      const ab = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
      return await fs._call('fs/write_binary', { path, dataBase64: NodeFirefoxFileSystem.arrayBufferToBase64(ab) });
    }
    if (typeof data === 'string') {
      if (data.startsWith('data:')) return await fs._call('fs/write_binary', { path, dataBase64: FileTools.extractBase64(data) });
      return await fs._call('fs/write_text', { path, content: data });
    }
    if (typeof data === 'object') return await fs._call('fs/write_text', { path, content: JSON.stringify(data) });
    return await fs._call('fs/write_text', { path, content: String(data) });
  }

  getBasePath() { return this.basePath; }

  async getDirectory(path) {
    const dirPath = NodeFirefoxFileSystem.normalizePath(path, true);
    const exists = await this._call('fs/exists', { path: dirPath });
    if (!exists) await this._call('fs/mkdir', { path: dirPath, parents: true });
    const stats = await this._call('fs/stat', { path: dirPath });
    if (!stats.isDirectory) throw new Error(`Path is not a directory: ${dirPath}`);
    return new NodeFirefoxDirectoryEntry(FileTools.getFilename(dirPath) || dirPath || '.', dirPath, this);
  }

  listDirectories(dirEntry) { return new Promise((resolve, reject) => dirEntry.createReader().readEntries(entries => resolve(entries.filter(e => e.isDirectory)), reject)); }
  async listAllDirectories(startDir) { const dirs = [], queue = [startDir]; while (queue.length) { const dir = queue.shift(); try { const sub = await this.listDirectories(dir); dirs.push(...sub); queue.push(...sub); } catch (e) { console.warn('[NodeFirefoxFileSystem] listAllDirectories', dir.name, e); } } return dirs; }
  listFiles(dirEntry) { return new Promise((resolve, reject) => dirEntry.createReader().readEntries(entries => resolve(entries.filter(e => e.isFile)), reject)); }
  getFile(fileEntry) { return new Promise((resolve, reject) => fileEntry.file(resolve, reject)); }

  async readFileContent(file) {
    if (file && file._path) return await this._call('fs/read_text', { path: file._path, encoding: 'utf-8' });
    return await new Promise((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(r.result); r.onerror = () => reject(r.error); r.readAsText(file); });
  }

  async readFileAsArrayBuffer(file) {
    if (file && file._path) {
      const b64 = await this._call('fs/read_binary', { path: file._path });
      const binary = atob(b64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      return bytes.buffer;
    }
    return await new Promise((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(r.result); r.onerror = () => reject(r.error); r.readAsArrayBuffer(file); });
  }

  saveFile(dirEntry, fileData, fileName) {
    return new Promise((resolve, reject) => {
      dirEntry.getFile(fileName, { create: true, exclusive: false }, async (fileEntry) => {
        try { if (fileData !== undefined && fileData !== null) await this.writeFile(fileEntry, fileData); resolve(fileEntry); }
        catch (err) { reject(err); }
      }, reject);
    });
  }

  createEmptyFile(dirEntry, fileName) { return new Promise((resolve, reject) => dirEntry.getFile(fileName, { create: true, exclusive: false }, resolve, reject)); }

  async writeFile(fileEntry, dataObj, isAppend) {
    if (isAppend) {
      try {
        const existing = await this._call('fs/read_text', { path: fileEntry.fullPath, encoding: 'utf-8' });
        const next = (typeof existing === 'string' ? existing : '') + (dataObj == null ? '' : String(dataObj));
        await NodeFirefoxFileSystem.writeData(this, fileEntry.fullPath, next);
        return;
      } catch (e) {}
    }
    await NodeFirefoxFileSystem.writeData(this, fileEntry.fullPath, dataObj);
  }

  async deleteFile(fileEntry) { await this._call('fs/remove', { path: fileEntry.fullPath, recursive: false }); return true; }
  createDirectory(rootDirEntry, dirName) { return new Promise((resolve, reject) => rootDirEntry.getDirectory(dirName, { create: true }, resolve, reject)); }
}
