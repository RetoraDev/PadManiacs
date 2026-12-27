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

  /**
   * Creates a Cordova-style directory reader backed by the localhost bridge.
   * @returns {Object} Reader with readEntries(successCallback, errorCallback)
   */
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

  /**
   * Resolves or creates a child directory entry through the bridge.
   * @param {string} path - Child directory path relative to this directory
   * @param {Object} [options] - Cordova-style options
   * @param {boolean} [options.create=false] - Create the directory when missing
   * @param {Function} successCallback - Called with the directory entry
   * @param {Function} errorCallback - Called with an Error on failure
   */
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

  /**
   * Resolves or creates a child file entry through the bridge.
   * @param {string} path - Child file path relative to this directory
   * @param {Object} [options] - Cordova-style options
   * @param {boolean} [options.create=false] - Create the file when missing
   * @param {Function} successCallback - Called with the file entry
   * @param {Function} errorCallback - Called with an Error on failure
   */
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

  /**
   * Recursively removes this directory and all of its contents.
   * @param {Function} successCallback - Called when removal completes
   * @param {Function} errorCallback - Called with an Error on failure
   */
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

  /**
   * Creates a Cordova-style writer for this file.
   * @param {Function} successCallback - Called with a writer exposing write(data, onDone, onError)
   * @param {Function} errorCallback - Called with an Error on failure
   */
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

  /**
   * Builds a Cordova-style file descriptor with metadata and URL helpers.
   * @param {Function} successCallback - Called with the file descriptor object
   * @param {Function} errorCallback - Called with an Error on failure
   */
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

  /**
   * Resolves the base URL of the localhost filesystem bridge.
   * @returns {string} Bridge API base URL
   */
  static getApiBase() {
    if (typeof window !== 'undefined' && window.__PM_NODE_FIREFOX_API__) return String(window.__PM_NODE_FIREFOX_API__);
    if (typeof location !== 'undefined' && /^https?:/i.test(location.origin)) return location.origin + '/__pm__';
    return 'http://127.0.0.1:4173/__pm__';
  }

  /**
   * Resolves the origin used to build file URLs for data directory assets.
   * @returns {string} Data origin URL
   */
  static getDataOrigin() {
    if (typeof window !== 'undefined' && window.__PM_NODE_FIREFOX_API__) {
      try { return new URL(window.__PM_NODE_FIREFOX_API__).origin; } catch (e) {}
    }
    if (typeof location !== 'undefined' && location.origin && /^https?:\/\//i.test(location.origin)) return location.origin;
    return 'http://127.0.0.1:4173';
  }

  /**
   * Converts a bridge-relative path into a browsable data URL.
   * @param {string} path - Path relative to the data directory
   * @param {boolean} [isDirectory=false] - Whether to append a trailing slash
   * @returns {string} Absolute data URL
   */
  static toDataUrl(path, isDirectory = false) {
    const raw = String(path == null ? '' : path).replace(/\\/g, '/').replace(/^\/+/, '');
    const trimmed = raw.replace(/\/+$/, '');
    const encoded = trimmed.split('/').map(encodeURIComponent).join('/');
    const suffix = ((isDirectory || /\/$/.test(raw)) && encoded) ? '/' : '';
    return NodeFirefoxFileSystem.getDataOrigin() + '/__pmdata__/' + encoded + suffix;
  }

  /**
   * Calls a filesystem endpoint on the localhost bridge.
   * @param {string} endpoint - Bridge endpoint such as fs/readdir
   * @param {Object} [payload={}] - JSON payload sent to the endpoint
   * @returns {Promise<*>} Unwrapped result value from the bridge
   * @throws {Error} When the HTTP request or bridge response fails
   */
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

  /**
   * Normalizes a bridge-relative path to forward slashes.
   * @param {string} path - Path to normalize
   * @param {boolean} [isDirectory=false] - Whether to keep a trailing slash
   * @returns {string} Normalized relative path
   */
  static normalizePath(path, isDirectory = false) {
    let p = String(path == null ? '' : path).replace(/\\/g, '/');
    p = p.replace(/^\/+/, '').replace(/\/+/g, '/');
    if (p === '.' || p === './') p = '';
    if (isDirectory) { if (p && !p.endsWith('/')) p += '/'; }
    else if (p.length > 1 && p.endsWith('/')) p = p.slice(0, -1);
    return p;
  }

  /**
   * Joins a base directory with a child path.
   * @param {string} base - Base directory path
   * @param {string} child - Child path segment
   * @param {boolean} [childIsDirectory=false] - Whether the child is a directory
   * @returns {string} Normalized joined path
   */
  static join(base, child, childIsDirectory = false) {
    const b = NodeFirefoxFileSystem.normalizePath(base, true);
    let c = String(child == null ? '' : child).replace(/\\/g, '/').replace(/^\/+/, '').replace(/\/+/g, '/');
    return NodeFirefoxFileSystem.normalizePath((b + c).replace(/\/+/g, '/'), childIsDirectory);
  }

  /**
   * Returns the parent directory of a bridge-relative path.
   * @param {string} path - Path whose parent is requested
   * @returns {string} Parent path, or an empty string at the root
   */
  static parentPath(path) {
    const p = NodeFirefoxFileSystem.normalizePath(path, false);
    const idx = p.lastIndexOf('/');
    return idx === -1 ? '' : p.slice(0, idx + 1);
  }

  /**
   * Encodes an ArrayBuffer or typed array as base64 text.
   * @param {ArrayBuffer|Uint8Array} buffer - Binary data to encode
   * @returns {string} Base64 representation
   */
  static arrayBufferToBase64(buffer) {
    const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
    let binary = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    return btoa(binary);
  }

  /**
   * Encodes a Blob as base64 text.
   * @param {Blob} blob - Blob to encode
   * @returns {Promise<string>} Base64 representation
   */
  static async blobToBase64(blob) {
    if (typeof blob.arrayBuffer === 'function') return NodeFirefoxFileSystem.arrayBufferToBase64(await blob.arrayBuffer());
    return await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => { try { resolve(FileTools.extractBase64(reader.result)); } catch (e) { reject(e); } };
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
  }

  /**
   * Writes text or binary data through the localhost bridge.
   * @param {NodeFirefoxFileSystem} fs - Filesystem adapter used for bridge calls
   * @param {string} filePath - Destination path relative to the data directory
   * @param {*} data - Data to write (text, Blob, ArrayBuffer, typed array, object)
   * @returns {Promise<*>} Bridge write result
   */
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

  /**
   * Returns the adapter base path.
   * @returns {string} Base path
   */
  getBasePath() { return this.basePath; }

  /**
   * Resolves or creates a directory through the bridge.
   * @param {string} path - Directory path relative to the data directory
   * @returns {Promise<NodeFirefoxDirectoryEntry>} Directory entry
   */
  async getDirectory(path) {
    const dirPath = NodeFirefoxFileSystem.normalizePath(path, true);
    const exists = await this._call('fs/exists', { path: dirPath });
    if (!exists) await this._call('fs/mkdir', { path: dirPath, parents: true });
    const stats = await this._call('fs/stat', { path: dirPath });
    if (!stats.isDirectory) throw new Error(`Path is not a directory: ${dirPath}`);
    return new NodeFirefoxDirectoryEntry(FileTools.getFilename(dirPath) || dirPath || '.', dirPath, this);
  }

  /**
   * Lists immediate child directories within a directory entry.
   * @param {NodeFirefoxDirectoryEntry} dirEntry - Directory entry to inspect
   * @returns {Promise<Array>} Child directory entries
   */
  listDirectories(dirEntry) { return new Promise((resolve, reject) => dirEntry.createReader().readEntries(entries => resolve(entries.filter(e => e.isDirectory)), reject)); }
  /**
   * Recursively lists all descendant directories under a starting entry.
   * @param {NodeFirefoxDirectoryEntry} startDir - Root directory entry
   * @returns {Promise<Array>} All descendant directory entries
   */
  async listAllDirectories(startDir) { const dirs = [], queue = [startDir]; while (queue.length) { const dir = queue.shift(); try { const sub = await this.listDirectories(dir); dirs.push(...sub); queue.push(...sub); } catch (e) { console.warn('[NodeFirefoxFileSystem] listAllDirectories', dir.name, e); } } return dirs; }
  /**
   * Lists immediate child files within a directory entry.
   * @param {NodeFirefoxDirectoryEntry} dirEntry - Directory entry to inspect
   * @returns {Promise<Array>} Child file entries
   */
  listFiles(dirEntry) { return new Promise((resolve, reject) => dirEntry.createReader().readEntries(entries => resolve(entries.filter(e => e.isFile)), reject)); }
  /**
   * Retrieves the file object from a file entry.
   * @param {NodeFirefoxFileEntry} fileEntry - File entry to resolve
   * @returns {Promise<Object>} File descriptor object
   */
  getFile(fileEntry) { return new Promise((resolve, reject) => fileEntry.file(resolve, reject)); }

  /**
   * Reads a file as text through the bridge.
   * @param {File|Object} file - File object to read
   * @returns {Promise<string>} Text content
   */
  async readFileContent(file) {
    if (file && file._path) return await this._call('fs/read_text', { path: file._path, encoding: 'utf-8' });
    return await new Promise((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(r.result); r.onerror = () => reject(r.error); r.readAsText(file); });
  }

  /**
   * Reads a file as an ArrayBuffer through the bridge.
   * @param {File|Object} file - File object to read
   * @returns {Promise<ArrayBuffer>} Binary content
   */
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

  /**
   * Saves data to a file, creating it when needed.
   * @param {NodeFirefoxDirectoryEntry} dirEntry - Parent directory entry
   * @param {string|Blob|ArrayBuffer} fileData - Data to write
   * @param {string} fileName - Destination file name
   * @returns {Promise<NodeFirefoxFileEntry>} File entry once saved
   */
  saveFile(dirEntry, fileData, fileName) {
    return new Promise((resolve, reject) => {
      dirEntry.getFile(fileName, { create: true, exclusive: false }, async (fileEntry) => {
        try { if (fileData !== undefined && fileData !== null) await this.writeFile(fileEntry, fileData); resolve(fileEntry); }
        catch (err) { reject(err); }
      }, reject);
    });
  }

  /**
   * Creates an empty file or opens an existing one.
   * @param {NodeFirefoxDirectoryEntry} dirEntry - Parent directory entry
   * @param {string} fileName - File name to create
   * @returns {Promise<NodeFirefoxFileEntry>} File entry
   */
  createEmptyFile(dirEntry, fileName) { return new Promise((resolve, reject) => dirEntry.getFile(fileName, { create: true, exclusive: false }, resolve, reject)); }

  /**
   * Writes data to an existing file entry.
   * @param {NodeFirefoxFileEntry} fileEntry - File entry to write to
   * @param {string|Blob|ArrayBuffer} dataObj - Data to write
   * @param {boolean} [isAppend=false] - Whether to append instead of overwrite
   * @returns {Promise<void>} Resolves when the write completes
   */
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

  /**
   * Deletes a file from the filesystem.
   * @param {NodeFirefoxFileEntry} fileEntry - File entry to remove
   * @returns {Promise<boolean>} Resolves true once the file is removed
   */
  async deleteFile(fileEntry) { await this._call('fs/remove', { path: fileEntry.fullPath, recursive: false }); return true; }
  /**
   * Creates a subdirectory inside a parent directory.
   * @param {NodeFirefoxDirectoryEntry} rootDirEntry - Parent directory entry
   * @param {string} dirName - Name of the subdirectory to create
   * @returns {Promise<NodeFirefoxDirectoryEntry>} New directory entry
   */
  createDirectory(rootDirEntry, dirName) { return new Promise((resolve, reject) => rootDirEntry.getDirectory(dirName, { create: true }, resolve, reject)); }
}
