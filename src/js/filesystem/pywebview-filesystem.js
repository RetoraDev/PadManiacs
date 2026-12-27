/**
 * @class PyWebViewDirectoryEntry
 * @category File System Classes
 * @summary Cordova-like DirectoryEntry for the pywebview Linux wrapper
 * @constructor
 * @param {string} name - Directory name
 * @param {string} fullPath - Path relative to the wrapper data directory
 * @param {PyWebViewFileSystem} fileSystem - Owning filesystem adapter
 * @features
 * Mimics the Cordova DirectoryEntry API used by the game
 * Uses pywebview bridge async methods (window.pywebview.api)
 * Paths are sandboxed to the wrapper data/ directory by the Python bridge
 * @description
 * PyWebViewDirectoryEntry adapts the pywebview Python bridge to the same
 * callback-style DirectoryEntry interface used by Cordova/NW.js file code.
 */
class PyWebViewDirectoryEntry {
  constructor(name, fullPath, fileSystem) {
    this.isFile = false;
    this.isDirectory = true;
    this.name = name;
    this.fullPath = PyWebViewFileSystem.normalizePath(fullPath, true);
    this.filesystem = fileSystem;
    this.nativeURL = this.fullPath;
  }

  /**
   * Creates a Cordova-style directory reader backed by the pywebview bridge.
   * @returns {Object} Reader with readEntries(successCallback, errorCallback)
   */
  createReader() {
    const api = this.filesystem.api;
    const dirPath = this.fullPath;
    const fs = this.filesystem;
    return {
      readEntries: async (successCallback, errorCallback) => {
        try {
          const items = await Promise.resolve(api.fs_readdir(dirPath));
          const base = await fs.getDataBaseUrl();
          const entries = (items || []).map(stats => {
            const entryPath = PyWebViewFileSystem.normalizePath(stats.path, !!stats.isDirectory);
            const entryName = stats.name || FileTools.getFilename(entryPath);
            const entry = stats.isDirectory
              ? new PyWebViewDirectoryEntry(entryName, entryPath, fs)
              : new PyWebViewFileEntry(entryName, entryPath, fs);
            entry.nativeURL = PyWebViewFileSystem.joinNativeUrl(base, entryPath, !!stats.isDirectory);
            return entry;
          });
          successCallback(entries);
        } catch (error) {
          errorCallback(error);
        }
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
    const api = this.filesystem.api;
    const fs = this.filesystem;
    const targetPath = PyWebViewFileSystem.join(this.fullPath, path, true);
    (async () => {
      try {
        const exists = await Promise.resolve(api.fs_exists(targetPath));
        if (!exists) {
          if (options && options.create) {
            await Promise.resolve(api.fs_mkdir(targetPath, true));
          } else {
            throw new Error(`Directory not found: ${targetPath}`);
          }
        }
        const stats = await Promise.resolve(api.fs_stat(targetPath));
        if (!stats.isDirectory) throw new Error(`Path is not a directory: ${targetPath}`);
        const entry = new PyWebViewDirectoryEntry(
          FileTools.getFilename(targetPath) || targetPath,
          targetPath,
          fs
        );
        entry.nativeURL = await fs.getNativeUrl(targetPath, true);
        successCallback(entry);
      } catch (error) {
        errorCallback(error);
      }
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
    const api = this.filesystem.api;
    const fs = this.filesystem;
    const targetPath = PyWebViewFileSystem.join(this.fullPath, path, false);
    (async () => {
      try {
        const exists = await Promise.resolve(api.fs_exists(targetPath));
        if (!exists) {
          if (options && options.create) {
            const parent = PyWebViewFileSystem.parentPath(targetPath);
            if (parent) await Promise.resolve(api.fs_mkdir(parent, true));
            await Promise.resolve(api.fs_write_text(targetPath, ''));
          } else {
            throw new Error(`File not found: ${targetPath}`);
          }
        }
        const stats = await Promise.resolve(api.fs_stat(targetPath));
        if (!stats.isFile) throw new Error(`Path is not a file: ${targetPath}`);
        const entry = new PyWebViewFileEntry(FileTools.getFilename(targetPath), targetPath, fs);
        entry.nativeURL = await fs.getNativeUrl(targetPath, false);
        successCallback(entry);
      } catch (error) {
        errorCallback(error);
      }
    })();
  }

  /**
   * Recursively removes this directory and all of its contents.
   * @param {Function} successCallback - Called when removal completes
   * @param {Function} errorCallback - Called with an Error on failure
   */
  removeRecursively(successCallback, errorCallback) {
    const api = this.filesystem.api;
    (async () => {
      try {
        await Promise.resolve(api.fs_remove(this.fullPath, true));
        successCallback();
      } catch (error) {
        errorCallback(error);
      }
    })();
  }
}

/**
 * @class PyWebViewFileEntry
 * @category File System Classes
 * @summary Cordova-like FileEntry for the pywebview Linux wrapper
 * @constructor
 * @param {string} name - File name
 * @param {string} fullPath - Path relative to the wrapper data directory
 * @param {PyWebViewFileSystem} fileSystem - Owning filesystem adapter
 * @features
 * Mimics Cordova FileEntry createWriter/file APIs
 * Writes text, data URLs, Blobs, ArrayBuffers and typed arrays through bridge
 * Reads file content through bridge as text or binary base64
 */
class PyWebViewFileEntry {
  constructor(name, fullPath, fileSystem) {
    this.isFile = true;
    this.isDirectory = false;
    this.name = name;
    this.fullPath = PyWebViewFileSystem.normalizePath(fullPath, false);
    this.filesystem = fileSystem;
    this.nativeURL = this.fullPath;
  }

  /**
   * Creates a Cordova-style writer for this file.
   * @param {Function} successCallback - Called with a writer exposing write(data, onDone, onError)
   * @param {Function} errorCallback - Called with an Error on failure
   */
  createWriter(successCallback, errorCallback) {
    const api = this.filesystem.api;
    const filePath = this.fullPath;
    try {
      const writer = {
        onwrite: null,
        onerror: null,
        write: async (data) => {
          try {
            await PyWebViewFileSystem.writeData(api, filePath, data);
            if (typeof writer.onwrite === 'function') writer.onwrite();
          } catch (error) {
            if (typeof writer.onerror === 'function') writer.onerror(error);
            else if (errorCallback) errorCallback(error);
          }
        }
      };
      // Compatibility with NodeFileSystem-style write(data, onDone, onError)
      const originalWrite = writer.write;
      writer.write = async (data, onDone, onError) => {
        try {
          await PyWebViewFileSystem.writeData(api, filePath, data);
          if (onDone) onDone();
          if (typeof writer.onwrite === 'function') writer.onwrite();
        } catch (error) {
          if (onError) onError(error);
          else if (typeof writer.onerror === 'function') writer.onerror(error);
          else if (errorCallback) errorCallback(error);
        }
      };
      successCallback(writer);
    } catch (error) {
      errorCallback(error);
    }
  }

  /**
   * Builds a Cordova-style file descriptor with metadata and URL helpers.
   * @param {Function} successCallback - Called with the file descriptor object
   * @param {Function} errorCallback - Called with an Error on failure
   */
  file(successCallback, errorCallback) {
    (async () => {
      try {
        const stats = await Promise.resolve(this.filesystem.api.fs_stat(this.fullPath));
        const localURL = await this.filesystem.getNativeUrl(this.fullPath, false);
        const file = {
          name: this.name,
          size: Number(stats.size || 0),
          type: FileTools.getMimeType(this.name),
          lastModified: stats.modified ? new Date(stats.modified) : new Date(),
          localURL,
          _path: this.fullPath,
          _pywebview: true
        };
        successCallback(file);
      } catch (error) {
        errorCallback(error);
      }
    })();
  }
}

/**
 * @class PyWebViewFileSystem
 * @category File System Classes
 * @summary File system adapter for the PadManiacs pywebview Linux wrapper
 * @features
 * Promise-based API matching CordovaFileSystem/NodeFileSystem
 * Delegates file operations to Python bridge (window.pywebview.api)
 * Supports text and binary writes/reads through base64 bridge methods
 * Normalizes paths relative to the wrapper data directory
 * @description
 * PyWebViewFileSystem is used when running inside the pywebview wrapper.
 * JavaScript calls the Python bridge exposed by pywebview; the bridge
 * sandboxes filesystem access to the wrapper's data/ directory.
 */
class PyWebViewFileSystem {
  constructor() {
    const api = window.pywebview && window.pywebview.api;
    if (!api) throw new Error('PyWebView bridge not available');
    this.api = api;
    this.basePath = '';
    this._dataBaseUrl = null;
    this._dataBaseUrlPromise = null;
  }

  /**
   * Resolves the file:// base URL of the bridge data directory.
   * @returns {Promise<string>} Base URL ending with a slash, or '' when unavailable
   */
  async getDataBaseUrl() {
    if (this._dataBaseUrl !== null) return this._dataBaseUrl;
    if (!this._dataBaseUrlPromise) {
      this._dataBaseUrlPromise = Promise.resolve(
        (this.api && typeof this.api.get_data_url === 'function') ? this.api.get_data_url() : ''
      ).then(url => {
        const base = String(url || '');
        this._dataBaseUrl = base ? (base.endsWith('/') ? base : base + '/') : '';
        return this._dataBaseUrl;
      }).catch(() => {
        this._dataBaseUrl = '';
        return '';
      });
    }
    return this._dataBaseUrlPromise;
  }

  /**
   * Builds an absolute URL for a bridge-relative path.
   * @param {string} path - Path relative to the bridge data directory
   * @param {boolean} isDirectory - Whether the path is a directory
   * @returns {Promise<string>} Absolute file URL, or the relative path if unavailable
   */
  async getNativeUrl(path, isDirectory = false) {
    const base = await this.getDataBaseUrl();
    return PyWebViewFileSystem.joinNativeUrl(base, path, isDirectory);
  }

  /**
   * Joins a native data base URL with a bridge-relative path.
   * @param {string} base - Base file URL ending with a slash
   * @param {string} path - Path relative to the data directory
   * @param {boolean} [isDirectory=false] - Whether to append a trailing slash
   * @returns {string} Absolute native URL
   */
  static joinNativeUrl(base, path, isDirectory = false) {
    if (!base) return PyWebViewFileSystem.normalizePath(path, isDirectory);
    const clean = PyWebViewFileSystem.normalizePath(path, false);
    const encoded = clean.split('/').map(encodeURIComponent).join('/');
    const suffix = (isDirectory && encoded && !encoded.endsWith('/')) ? '/' : '';
    return base + encoded + suffix;
  }

  /**
   * Normalizes a bridge-relative path to forward slashes.
   * @param {string} path - Path to normalize
   * @param {boolean} [isDirectory=false] - Whether to keep a trailing slash
   * @returns {string} Normalized relative path
   */
  static normalizePath(path, isDirectory = false) {
    let p = String(path == null ? '' : path).replace(/\\/g, '/');
    p = p.replace(/^\/+/, '');
    p = p.replace(/\/+/g, '/');
    if (p === '.' || p === './') p = '';
    if (isDirectory) {
      if (p && !p.endsWith('/')) p += '/';
    } else {
      if (p.length > 1 && p.endsWith('/')) p = p.slice(0, -1);
    }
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
    const b = PyWebViewFileSystem.normalizePath(base, true);
    let c = String(child == null ? '' : child).replace(/\\/g, '/').replace(/^\/+/, '');
    c = c.replace(/\/+/g, '/');
    const joined = (b + c).replace(/\/+/g, '/');
    return PyWebViewFileSystem.normalizePath(joined, childIsDirectory);
  }

  /**
   * Returns the parent directory of a bridge-relative path.
   * @param {string} path - Path whose parent is requested
   * @returns {string} Parent path, or an empty string at the root
   */
  static parentPath(path) {
    const p = PyWebViewFileSystem.normalizePath(path, false);
    const idx = p.lastIndexOf('/');
    return idx === -1 ? '' : p.slice(0, idx + 1);
  }

  /**
   * Encodes a Blob as base64 text.
   * @param {Blob} blob - Blob to encode
   * @returns {Promise<string>} Base64 representation
   */
  static async blobToBase64(blob) {
    if (typeof blob.arrayBuffer === 'function') {
      const ab = await blob.arrayBuffer();
      return PyWebViewFileSystem.arrayBufferToBase64(ab);
    }
    return await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        try { resolve(FileTools.extractBase64(reader.result)); }
        catch (e) { reject(e); }
      };
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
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
    for (let i = 0; i < bytes.length; i += chunk) {
      const sub = bytes.subarray(i, i + chunk);
      binary += String.fromCharCode.apply(null, sub);
    }
    return btoa(binary);
  }

  /**
   * Writes text or binary data through the pywebview bridge.
   * @param {Object} api - pywebview bridge API object
   * @param {string} filePath - Destination path relative to the data directory
   * @param {*} data - Data to write (text, Blob, ArrayBuffer, typed array, object)
   * @returns {Promise<void>} Resolves when the write completes
   */
  static async writeData(api, filePath, data) {
    const path = PyWebViewFileSystem.normalizePath(filePath, false);
    if (data == null) {
      await Promise.resolve(api.fs_write_text(path, ''));
      return;
    }

    const isBlobLike = (typeof Blob !== 'undefined' && data instanceof Blob) ||
      (data && typeof data === 'object' && Object.prototype.toString.call(data) === '[object Blob]');
    if (isBlobLike) {
      const base64 = await PyWebViewFileSystem.blobToBase64(data);
      await Promise.resolve(api.fs_write_binary(path, base64));
      return;
    }

    if (data instanceof ArrayBuffer) {
      await Promise.resolve(api.fs_write_binary(path, PyWebViewFileSystem.arrayBufferToBase64(data)));
      return;
    }

    if (ArrayBuffer.isView && ArrayBuffer.isView(data)) {
      const ab = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
      await Promise.resolve(api.fs_write_binary(path, PyWebViewFileSystem.arrayBufferToBase64(ab)));
      return;
    }

    if (typeof data === 'string') {
      if (data.startsWith('data:')) {
        await Promise.resolve(api.fs_write_binary(path, FileTools.extractBase64(data)));
      } else {
        await Promise.resolve(api.fs_write_text(path, data));
      }
      return;
    }

    if (typeof data === 'object') {
      await Promise.resolve(api.fs_write_text(path, JSON.stringify(data)));
      return;
    }

    await Promise.resolve(api.fs_write_text(path, String(data)));
  }

  /**
   * Returns the adapter base path.
   * @returns {string} Base path
   */
  getBasePath() {
    return this.basePath;
  }

  /**
   * Resolves or creates a directory through the pywebview bridge.
   * @param {string} path - Directory path relative to the data directory
   * @returns {Promise<PyWebViewDirectoryEntry>} Directory entry
   */
  async getDirectory(path) {
    const dirPath = PyWebViewFileSystem.normalizePath(path, true);
    try {
      const exists = await Promise.resolve(this.api.fs_exists(dirPath));
      if (!exists) await Promise.resolve(this.api.fs_mkdir(dirPath, true));
      const stats = await Promise.resolve(this.api.fs_stat(dirPath));
      if (!stats.isDirectory) throw new Error(`Path is not a directory: ${dirPath}`);
      const entry = new PyWebViewDirectoryEntry(FileTools.getFilename(dirPath) || dirPath || '.', dirPath, this);
      entry.nativeURL = await this.getNativeUrl(dirPath, true);
      return entry;
    } catch (error) {
      console.error('[PyWebViewFileSystem] getDirectory failed', dirPath, error);
      throw error;
    }
  }

  /**
   * Lists immediate child directories within a directory entry.
   * @param {PyWebViewDirectoryEntry} dirEntry - Directory entry to inspect
   * @returns {Promise<Array>} Child directory entries
   */
  listDirectories(dirEntry) {
    return new Promise((resolve, reject) => {
      dirEntry.createReader().readEntries(
        entries => resolve(entries.filter(e => e.isDirectory)),
        err => reject(err)
      );
    });
  }

  /**
   * Recursively lists all descendant directories under a starting entry.
   * @param {PyWebViewDirectoryEntry} startDir - Root directory entry
   * @returns {Promise<Array>} All descendant directory entries
   */
  async listAllDirectories(startDir) {
    const dirs = [];
    const queue = [startDir];
    while (queue.length) {
      const dir = queue.shift();
      try {
        const subDirs = await this.listDirectories(dir);
        dirs.push(...subDirs);
        queue.push(...subDirs);
      } catch (error) {
        console.warn(`[PyWebViewFileSystem] Error listing directories in ${dir.name}:`, error);
      }
    }
    return dirs;
  }

  /**
   * Lists immediate child files within a directory entry.
   * @param {PyWebViewDirectoryEntry} dirEntry - Directory entry to inspect
   * @returns {Promise<Array>} Child file entries
   */
  listFiles(dirEntry) {
    return new Promise((resolve, reject) => {
      dirEntry.createReader().readEntries(
        entries => resolve(entries.filter(e => e.isFile)),
        err => reject(err)
      );
    });
  }

  /**
   * Retrieves the file object from a file entry.
   * @param {PyWebViewFileEntry} fileEntry - File entry to resolve
   * @returns {Promise<Object>} File descriptor object
   */
  getFile(fileEntry) {
    return new Promise((resolve, reject) => {
      fileEntry.file(file => resolve(file), err => reject(err));
    });
  }

  /**
   * Reads a file as text through the bridge.
   * @param {File|Object} file - File object to read
   * @returns {Promise<string>} Text content
   */
  async readFileContent(file) {
    if (file && file._path) {
      return await Promise.resolve(this.api.fs_read_text(file._path, 'utf-8'));
    }
    return await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(reader.error);
      reader.readAsText(file);
    });
  }

  /**
   * Reads a file as an ArrayBuffer through the bridge.
   * @param {File|Object} file - File object to read
   * @returns {Promise<ArrayBuffer>} Binary content
   */
  async readFileAsArrayBuffer(file) {
    if (file && file._path) {
      const b64 = await Promise.resolve(this.api.fs_read_binary(file._path));
      const binary = atob(b64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      return bytes.buffer;
    }
    return await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(reader.error);
      reader.readAsArrayBuffer(file);
    });
  }

  /**
   * Saves data to a file, creating it when needed.
   * @param {PyWebViewDirectoryEntry} dirEntry - Parent directory entry
   * @param {string|Blob|ArrayBuffer} fileData - Data to write
   * @param {string} fileName - Destination file name
   * @returns {Promise<PyWebViewFileEntry>} File entry once saved
   */
  saveFile(dirEntry, fileData, fileName) {
    return new Promise((resolve, reject) => {
      dirEntry.getFile(fileName, { create: true, exclusive: false },
        async (fileEntry) => {
          try {
            if (fileData !== undefined && fileData !== null) {
              await this.writeFile(fileEntry, fileData);
            }
            resolve(fileEntry);
          } catch (err) { reject(err); }
        },
        error => reject(error)
      );
    });
  }

  /**
   * Creates an empty file or opens an existing one.
   * @param {PyWebViewDirectoryEntry} dirEntry - Parent directory entry
   * @param {string} fileName - File name to create
   * @returns {Promise<PyWebViewFileEntry>} File entry
   */
  createEmptyFile(dirEntry, fileName, isAppend) {
    return new Promise((resolve, reject) => {
      dirEntry.getFile(fileName, { create: true, exclusive: false },
        fileEntry => resolve(fileEntry),
        err => reject(err)
      );
    });
  }

  /**
   * Writes data to an existing file entry.
   * @param {PyWebViewFileEntry} fileEntry - File entry to write to
   * @param {string|Blob|ArrayBuffer} dataObj - Data to write
   * @param {boolean} [isAppend=false] - Whether to append instead of overwrite
   * @returns {Promise<void>} Resolves when the write completes
   */
  async writeFile(fileEntry, dataObj, isAppend) {
    // Bridge write is overwrite; append not natively supported by bridge v1.
    if (isAppend) {
      try {
        const existing = await Promise.resolve(this.api.fs_read_text(fileEntry.fullPath, 'utf-8'));
        const next = (typeof existing === 'string' ? existing : '') + (dataObj == null ? '' : String(dataObj));
        await PyWebViewFileSystem.writeData(this.api, fileEntry.fullPath, next);
        return;
      } catch (e) {
        // Fall through to overwrite if file missing/unreadable
      }
    }
    await PyWebViewFileSystem.writeData(this.api, fileEntry.fullPath, dataObj);
  }

  /**
   * Deletes a file from the filesystem.
   * @param {PyWebViewFileEntry} fileEntry - File entry to remove
   * @returns {Promise<boolean>} Resolves true once the file is removed
   */
  async deleteFile(fileEntry) {
    await Promise.resolve(this.api.fs_remove(fileEntry.fullPath, false));
    return true;
  }

  /**
   * Creates a subdirectory inside a parent directory.
   * @param {PyWebViewDirectoryEntry} rootDirEntry - Parent directory entry
   * @param {string} dirName - Name of the subdirectory to create
   * @returns {Promise<PyWebViewDirectoryEntry>} New directory entry
   */
  createDirectory(rootDirEntry, dirName) {
    return new Promise((resolve, reject) => {
      rootDirEntry.getDirectory(dirName, { create: true },
        dirEntry => resolve(dirEntry),
        err => reject(err)
      );
    });
  }
}
