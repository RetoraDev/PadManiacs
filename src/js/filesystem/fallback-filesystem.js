/**
 * @class FallbackFileSystem
 * @category File System Classes
 * @summary Stub for web environments without file access
 * @constructor
 * @features
 * Rejects every operation with a clear error message
 * Satisfies the same interface as real filesystem implementations
 * Prevents runtime crashes when file access is unavailable
 * @description
 * FallbackFileSystem is a no-op implementation used when no native file system
 * API is available (standard web browsers). Every method returns a rejected
 * Promise so callers receive a consistent error without needing environment
 * checks of their own.
 * @example
 * // The fallback is selected automatically when neither NW.js nor Cordova is detected
 * const fs = new FileSystemTools();
 * // fs.fileSystem will be a FallbackFileSystem instance in a browser
 * try {
 *   await fs.getDirectory('Songs/');
 * } catch (e) {
 *   console.warn('File system not supported:', e.message);
 * }
 */
class FallbackFileSystem {
  // Fallback implementation for browsers without file system access
  /**
   * Rejects directory lookup because the environment has no filesystem.
   * @param {string} path - Directory path requested
   * @returns {Promise<never>} Rejects with an unsupported-environment error
   */
  getDirectory(path) {
    return Promise.reject(new Error('File system not available in this environment'));
  }

  /**
   * Rejects directory listing because the environment has no filesystem.
   * @param {Object} dirEntry - Directory entry requested
   * @returns {Promise<never>} Rejects with an unsupported-environment error
   */
  listDirectories(dirEntry) {
    return Promise.reject(new Error('File system not available in this environment'));
  }

  /**
   * Rejects recursive directory listing because the environment has no filesystem.
   * @param {Object} startDir - Directory entry requested
   * @returns {Promise<never>} Rejects with an unsupported-environment error
   */
  listAllDirectories(startDir) {
    return Promise.reject(new Error('File system not available in this environment'));
  }

  /**
   * Rejects file listing because the environment has no filesystem.
   * @param {Object} dirEntry - Directory entry requested
   * @returns {Promise<never>} Rejects with an unsupported-environment error
   */
  listFiles(dirEntry) {
    return Promise.reject(new Error('File system not available in this environment'));
  }

  /**
   * Rejects file lookup because the environment has no filesystem.
   * @param {Object} fileEntry - File entry requested
   * @returns {Promise<never>} Rejects with an unsupported-environment error
   */
  getFile(fileEntry) {
    return Promise.reject(new Error('File system not available in this environment'));
  }

  /**
   * Rejects file reads because the environment has no filesystem.
   * @param {File|Object} file - File object requested
   * @returns {Promise<never>} Rejects with an unsupported-environment error
   */
  readFileContent(file) {
    return Promise.reject(new Error('File system not available in this environment'));
  }
  
  /**
   * Rejects file writes because the environment has no filesystem.
   * @param {Object} dirEntry - Parent directory requested
   * @param {string|Blob|ArrayBuffer} fileData - Data requested to write
   * @param {string} fileName - File name requested
   * @returns {Promise<never>} Rejects with an unsupported-environment error
   */
  saveFile(dirEntry, fileData, fileName) {
    return Promise.reject(new Error('File system not available in this environment'));
  }
  
  /**
   * Rejects empty-file creation because the environment has no filesystem.
   * @param {Object} dirEntry - Parent directory requested
   * @param {string} fileName - File name requested
   * @param {boolean} isAppend - Append flag requested
   * @returns {Promise<never>} Rejects with an unsupported-environment error
   */
  createEmptyFile(dirEntry, fileName, isAppend) {
    return Promise.reject(new Error('File system not available in this environment'));
  }
  
  /**
   * Rejects file writes because the environment has no filesystem.
   * @param {Object} fileEntry - File entry requested
   * @param {string|Blob|ArrayBuffer} dataObj - Data requested to write
   * @param {boolean} isAppend - Append flag requested
   * @returns {Promise<never>} Rejects with an unsupported-environment error
   */
  writeFile(fileEntry, dataObj, isAppend) {
    return Promise.reject(new Error('File system not available in this environment'));
  }
  
  /**
   * Rejects file deletion because the environment has no filesystem.
   * @param {Object} fileEntry - File entry requested
   * @returns {Promise<never>} Rejects with an unsupported-environment error
   */
  deleteFile(fileEntry) {
    return Promise.reject(new Error('File system not available in this environment'));
  }
  
  /**
   * Rejects directory creation because the environment has no filesystem.
   * @param {Object} rootDirEntry - Parent directory requested
   * @param {string} dirName - Directory name requested
   * @returns {Promise<never>} Rejects with an unsupported-environment error
   */
  createDirectory(rootDirEntry, dirName) {
    return Promise.reject(new Error('File system not available in this environment'));
  }
}