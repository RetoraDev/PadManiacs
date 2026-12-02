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

    // Check for pywebview bridge
    if (typeof window !== 'undefined' && window.pywebview && window.pywebview.api) {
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
  getDirectory(path) {
    return this.fileSystem.getDirectory(path);
  }

  listDirectories(dirEntry) {
    return this.fileSystem.listDirectories(dirEntry);
  }

  listAllDirectories(startDir) {
    return this.fileSystem.listAllDirectories(startDir);
  }

  listFiles(dirEntry) {
    return this.fileSystem.listFiles(dirEntry);
  }

  getFile(fileEntry) {
    return this.fileSystem.getFile(fileEntry);
  }

  readFileContent(file) {
    return this.fileSystem.readFileContent(file);
  }
  
  saveFile(dirEntry, fileData, fileName) {
    return this.fileSystem.saveFile(dirEntry, fileData, fileName);
  }
  
  createEmptyFile(dirEntry, fileName, isAppend) {
    return this.fileSystem.createEmptyFile(dirEntry, fileName, isAppend);
  }
  
  writeFile(fileEntry, dataObj, isAppend) {
    return this.fileSystem.writeFile(fileEntry, dataObj, isAppend);
  }
  
  deleteFile(fileEntry) {
    return this.fileSystem.deleteFile(fileEntry);
  }
  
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
    return this.platform === 'nwjs' || this.platform === 'cordova' || this.platform === 'pywebview' || this.platform === 'node-firefox';
  }

  /**
   * Terminates the application on supported platforms.
   */
  exitApp() {
    if (this.platform === 'nwjs') {
      if (typeof nw !== 'undefined' && nw.App) {
        nw.App.quit();
      }
    } else if (this.platform === 'cordova') {
      if (typeof navigator !== 'undefined' && navigator.app) {
        navigator.app.exitApp();
      }
    } else if (this.platform === 'pywebview') {
      const api = window.pywebview && window.pywebview.api;
      if (api && typeof api.exit_app === 'function') {
        Promise.resolve(api.exit_app()).catch(console.error);
      }
    } else if (this.platform === 'node-firefox') {
      const base = (typeof window !== 'undefined' && window.__PM_NODE_FIREFOX_API__)
        ? window.__PM_NODE_FIREFOX_API__
        : (location.origin + '/__pm__');
      fetch(base.replace(/\/$/, '') + '/exit', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }).catch(console.error);
    }
  }
}