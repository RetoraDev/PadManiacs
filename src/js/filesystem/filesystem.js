/**
 * @class FileSystemTools
 * @category File System Classes
 * @summary Platform-agnostic file system access wrapper
 * @constructor
 * @features
 * Auto-detects runtime platform (Node/NW.js, Cordova, or browser)
 * Delegates all operations to the platform-specific implementation
 * Provides uniform API for directory listing, file reading, and writing
 * @description
 * FileSystemTools wraps platform-specific file system implementations behind a single
 * consistent API. It detects the current runtime on construction and selects the
 * appropriate backend (NodeFileSystem, CordovaFileSystem, or FallbackFileSystem) so
 * that the rest of the application never needs to care about the environment.
 * @example
 * // Accessing the file system from any platform
 * const fs = new FileSystemTools();
 * const rootDir = await fs.getDirectory('Songs/');
 * const files = await fs.listFiles(rootDir);
 * for (const fileEntry of files) {
 *   const file = await fs.getFile(fileEntry);
 *   const content = await fs.readFileContent(file);
 *   console.log(file.name, content.substring(0, 100));
 * }
 */
class FileSystemTools {
  constructor() {
    /** @type {string} The detected runtime platform identifier */
    this.platform = this.detectPlatform();

    if (this.platform === 'node-firefox') {
      /** @type {Object} The platform-specific filesystem adapter */
      this.fileSystem = new NodeFirefoxFileSystem();
    } else if (this.platform === 'pywebview') {
      this.fileSystem = new PyWebViewFileSystem();
    } else if (this.platform === 'nwjs') {
      this.fileSystem = new NodeFileSystem();
    } else if (this.platform === 'cordova') {
      this.fileSystem = new CordovaFileSystem();
    } else {
      this.fileSystem = new FallbackFileSystem();
    }

    console.log(`FileSystem: Using ${this.platform} implementation`);
  }

  /**
   * Checks whether the pywebview bridge is fully initialized.
   * pywebview creates window.pywebview.api before attaching the bridge methods, so
   * checking for a known method avoids treating an empty api object as ready.
   * @returns {boolean} True when the pywebview API methods are available
   */
  static isPyWebViewReady() {
    return typeof window !== 'undefined' && !!window.pywebview && !!window.pywebview.api &&
      typeof window.pywebview.api.fs_exists === 'function';
  }

  /**
   * Resolves once the pywebview bridge is ready, or after the given timeout.
   * @param {number} timeout - Maximum wait time in milliseconds
   * @returns {Promise<boolean>} True when the bridge became ready
   */
  static waitForPyWebView(timeout = 5000) {
    if (FileSystemTools.isPyWebViewReady()) return Promise.resolve(true);
    if (typeof window === 'undefined') return Promise.resolve(false);
    return new Promise(resolve => {
      let settled = false;
      let poll = null;
      let timer = null;
      function cleanup() {
        clearInterval(poll);
        clearTimeout(timer);
        window.removeEventListener('pywebviewready', check);
      }
      function finish(ready) {
        if (settled) return;
        settled = true;
        cleanup();
        resolve(ready);
      }
      function check() {
        if (FileSystemTools.isPyWebViewReady()) finish(true);
      }
      window.addEventListener('pywebviewready', check);
      poll = setInterval(check, 50);
      timer = setTimeout(() => finish(FileSystemTools.isPyWebViewReady()), timeout);
    });
  }

  /**
   * Determines the current runtime platform by checking for Node+Firefox bridge,
   * pywebview, NW.js, Cordova, or falling back to the browser environment.
   * @returns {string} One of 'node-firefox', 'pywebview', 'nwjs', 'cordova', or 'fallback'
   */
  detectPlatform() {
    // Check for Node+Firefox localhost bridge
    if (typeof window !== 'undefined' && (window.__PM_NODE_FIREFOX__ || window.__PM_NODE_FIREFOX_API__)) {
      return 'node-firefox';
    }
    if (typeof location !== 'undefined' && /^https?:$/i.test(location.protocol) &&
        (location.hostname === '127.0.0.1' || location.hostname === 'localhost') &&
        typeof CURRENT_ENVIRONMENT !== 'undefined' && CURRENT_ENVIRONMENT === ENVIRONMENT.NODE_FIREFOX) {
      return 'node-firefox';
    }

    // Check for pywebview bridge (must be fully initialized)
    if (FileSystemTools.isPyWebViewReady()) {
      return 'pywebview';
    }

    // Check for NW.js
    if (typeof nw !== 'undefined' && nw.process) {
      return 'nwjs';
    }

    // Check for Cordova
    if (typeof cordova !== 'undefined' && cordova.file) {
      return 'cordova';
    }

    return 'fallback';
  }

  // Wrap all Cordova FileSystem methods
  /**
   * Resolves a directory path through the active platform backend.
   * @param {string} path - Directory path relative to the platform root
   * @returns {Promise<Object>} Resolves with the directory entry
   */
  getDirectory(path) {
    return this.fileSystem.getDirectory(path);
  }

  /**
   * Lists immediate child directories within a directory entry.
   * @param {Object} dirEntry - Directory entry to inspect
   * @returns {Promise<Array>} Resolves with child directory entries
   */
  listDirectories(dirEntry) {
    return this.fileSystem.listDirectories(dirEntry);
  }

  /**
   * Recursively lists all descendant directories under a starting entry.
   * @param {Object} startDir - Directory entry to traverse
   * @returns {Promise<Array>} Resolves with every descendant directory entry
   */
  listAllDirectories(startDir) {
    return this.fileSystem.listAllDirectories(startDir);
  }

  /**
   * Lists immediate child files within a directory entry.
   * @param {Object} dirEntry - Directory entry to inspect
   * @returns {Promise<Array>} Resolves with child file entries
   */
  listFiles(dirEntry) {
    return this.fileSystem.listFiles(dirEntry);
  }

  /**
   * Retrieves the platform file object from a file entry.
   * @param {Object} fileEntry - File entry to resolve
   * @returns {Promise<File|Object>} Resolves with the file descriptor
   */
  getFile(fileEntry) {
    return this.fileSystem.getFile(fileEntry);
  }

  /**
   * Reads a file as text through the active backend.
   * @param {File|Object} file - File object to read
   * @returns {Promise<string>} Resolves with the text content
   */
  readFileContent(file) {
    return this.fileSystem.readFileContent(file);
  }
  
  /**
   * Saves data to a file, creating it when needed.
   * @param {Object} dirEntry - Parent directory entry
   * @param {string|Blob|ArrayBuffer} fileData - Data to write
   * @param {string} fileName - Destination file name
   * @returns {Promise<Object>} Resolves with the file entry
   */
  saveFile(dirEntry, fileData, fileName) {
    return this.fileSystem.saveFile(dirEntry, fileData, fileName);
  }
  
  /**
   * Creates an empty file or opens an existing file.
   * @param {Object} dirEntry - Parent directory entry
   * @param {string} fileName - File name to create
   * @param {boolean} isAppend - Whether to append to existing content
   * @returns {Promise<Object>} Resolves with the file entry
   */
  createEmptyFile(dirEntry, fileName, isAppend) {
    return this.fileSystem.createEmptyFile(dirEntry, fileName, isAppend);
  }
  
  /**
   * Writes data to an existing file entry.
   * @param {Object} fileEntry - File entry to write to
   * @param {string|Blob|ArrayBuffer} dataObj - Data to write
   * @param {boolean} isAppend - Whether to append instead of overwrite
   * @returns {Promise<Object>} Resolves with the file writer
   */
  writeFile(fileEntry, dataObj, isAppend) {
    return this.fileSystem.writeFile(fileEntry, dataObj, isAppend);
  }
  
  /**
   * Deletes a file from the filesystem.
   * @param {Object} fileEntry - File entry to remove
   * @returns {Promise<boolean>} Resolves true once the file is removed
   */
  deleteFile(fileEntry) {
    return this.fileSystem.deleteFile(fileEntry);
  }
  
  /**
   * Creates a subdirectory inside a parent directory.
   * @param {Object} rootDirEntry - Parent directory entry
   * @param {string} dirName - Name of the subdirectory to create
   * @returns {Promise<Object>} Resolves with the new directory entry
   */
  createDirectory(rootDirEntry, dirName) {
    return this.fileSystem.createDirectory(rootDirEntry, dirName);
  }
  
  // Additional utility methods
  /**
   * Returns the base directory path for the current platform.
   * Meaningful on NW.js and pywebview; returns empty string on other platforms.
   * @returns {string} The base path or an empty string
   */
  getBasePath() {
    if ((this.platform === 'nwjs' || this.platform === 'pywebview' || this.platform === 'node-firefox') && this.fileSystem.getBasePath) {
      return this.fileSystem.getBasePath();
    }
    return '';
  }

  /**
   * Checks whether the application can be programmatically closed on this platform.
   * @returns {boolean} True if the platform supports app exit
   */
  canExitApp() {
    const env = (typeof CURRENT_ENVIRONMENT !== 'undefined') ? CURRENT_ENVIRONMENT : null;
    return this.platform === 'nwjs' || this.platform === 'cordova' || this.platform === 'pywebview' || this.platform === 'node-firefox' ||
      (typeof ENVIRONMENT !== 'undefined' && (env === ENVIRONMENT.NWJS || env === ENVIRONMENT.CORDOVA || env === ENVIRONMENT.PYWEBVIEW || env === ENVIRONMENT.NODE_FIREFOX));
  }

  /**
   * Terminates the application on supported platforms.
   */
  exitApp() {
    const env = (typeof CURRENT_ENVIRONMENT !== 'undefined') ? CURRENT_ENVIRONMENT : null;
    const isEnv = name => typeof ENVIRONMENT !== 'undefined' && env === ENVIRONMENT[name];

    if (this.platform === 'nwjs' || isEnv('NWJS')) {
      if (typeof nw !== 'undefined' && nw.App) {
        nw.App.quit();
      }
    } else if (this.platform === 'cordova' || isEnv('CORDOVA')) {
      if (typeof navigator !== 'undefined' && navigator.app) {
        navigator.app.exitApp();
      }
    } else if (this.platform === 'pywebview' || isEnv('PYWEBVIEW')) {
      FileSystemTools.waitForPyWebView().then(ready => {
        if (!ready) {
          if (typeof window !== 'undefined') { try { window.close(); } catch (e) {} }
          return;
        }
        const api = window.pywebview && window.pywebview.api;
        if (api && typeof api.exit_app === 'function') {
          Promise.resolve(api.exit_app()).catch(console.error);
        }
      });
    } else if (this.platform === 'node-firefox' || isEnv('NODE_FIREFOX')) {
      const base = (typeof window !== 'undefined' && window.__PM_NODE_FIREFOX_API__)
        ? window.__PM_NODE_FIREFOX_API__
        : (((typeof location !== 'undefined' && location.origin) ? location.origin : 'http://127.0.0.1:4173') + '/__pm__');
      fetch(base.replace(/\/$/, '') + '/exit', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }).catch(console.error);
    }
  }
}