/**
 * @class PadManiacsJSON
 * @category Parser Classes
 * @summary Read/write PadManiacs sidecar data (padmaniacs.json)
 * @constructor
 * @features
 * Loads and saves padmaniacs.json alongside chart files without contaminating .SM
 * Stores editor markers (beat positions) and is extensible for future data
 * Works with FileSystemTools on external/NW.js/Cordova storage and with file maps
 * Can be embedded in and restored from .zip imports/exports
 * @description
 * Provides a small sidecar format for PadManiacs-specific metadata that should not
 * live inside StepMania .SM files. Currently stores editor time markers as a list of
 * beat positions.
 */
class PadManiacsJSON {
  /** @type {number} Current sidecar format version */
  static VERSION = 1;
  
  /** @returns {string} Sidecar filename used for PadManiacs metadata */
  static get FILENAME() { return "padmaniacs.json"; }

  /**
   * Creates an empty sidecar data object.
   * @returns {Object} Empty sidecar object with version and empty markers array
   */
  static createEmpty() {
    return { version: PadManiacsJSON.VERSION, markers: [] };
  }

  /**
   * Parses sidecar content from JSON text or an already parsed object.
   * @param {string|Object} content - JSON text or data object to parse
   * @returns {Object} Normalized sidecar data with numeric beat markers
   */
  static parse(content) {
    if (!content) return this.createEmpty();
    try {
      const data = typeof content === "string" ? JSON.parse(content) : content;
      if (!data || typeof data !== "object") return this.createEmpty();
      const markers = Array.isArray(data.markers) ? data.markers : [];
      return {
        version: data.version || 1,
        markers: markers
          .map(m => {
            if (typeof m === "number") return { beat: m };
            if (m && typeof m === "object" && typeof m.beat === "number") return { beat: m.beat };
            return null;
          })
          .filter(m => m && isFinite(m.beat))
      };
    } catch (e) {
      return this.createEmpty();
    }
  }

  /**
   * Serializes sidecar data to formatted JSON text.
   * @param {Object} data - Sidecar data to serialize
   * @returns {string} Pretty-printed JSON string
   */
  static stringify(data) {
    const out = data && typeof data === "object" ? data : this.createEmpty();
    if (!Array.isArray(out.markers)) out.markers = [];
    if (!out.version) out.version = 1;
    return JSON.stringify(out, null, 2);
  }

  /**
   * Loads padmaniacs.json from a directory entry when present.
   * @param {Object} fileSystem - File system helper with listFiles/getFile/readFileContent
   * @param {Object} dirEntry - Directory entry to search
   * @returns {Promise<Object>} Parsed sidecar data, or empty data when missing/unreadable
   */
  static async loadFromDirectory(fileSystem, dirEntry) {
    try {
      const files = await fileSystem.listFiles(dirEntry);
      const entry = files.find(f => f.name && f.name.toLowerCase() === this.FILENAME);
      if (!entry) return this.createEmpty();
      const file = await fileSystem.getFile(entry);
      const content = await fileSystem.readFileContent(file);
      return this.parse(content);
    } catch (e) {
      return this.createEmpty();
    }
  }

  /**
   * Writes sidecar data as padmaniacs.json into a directory.
   * @param {Object} fileSystem - File system helper with saveFile
   * @param {Object} dirEntry - Destination directory entry
   * @param {Object} data - Sidecar data to save
   * @returns {Promise<boolean>} True when saved successfully
   */
  static async saveToDirectory(fileSystem, dirEntry, data) {
    try {
      const content = this.stringify(data);
      await fileSystem.saveFile(dirEntry, content, this.FILENAME);
      return true;
    } catch (e) {
      console.warn("Failed to save padmaniacs.json:", e);
      return false;
    }
  }

  /**
   * Loads sidecar data from a file map keyed by filename.
   * @param {Object} files - File map containing an optional padmaniacs.json entry
   * @returns {Promise<Object>} Parsed sidecar data, or empty data when missing/unreadable
   */
  static async loadFromFileMap(files) {
    if (!files) return this.createEmpty();
    try {
      const key = Object.keys(files).find(k => k.toLowerCase() === this.FILENAME);
      if (!key) return this.createEmpty();
      const file = files[key];
      let content = null;
      if (typeof file === "string") content = file;
      else if (typeof FileTools !== "undefined" && FileTools.readTextFile) content = await FileTools.readTextFile(file);
      else if (file && typeof file.text === "function") content = await file.text();
      return this.parse(content);
    } catch (e) {
      return this.createEmpty();
    }
  }

  /**
   * Loads sidecar data from a JSZip archive.
   * @param {Object} zipContent - JSZip archive to search
   * @returns {Promise<Object>} Parsed sidecar data, or empty data when missing/unreadable
   */
  static async loadFromZip(zipContent) {
    try {
      let entry = zipContent.file(this.FILENAME);
      if (!entry) {
        zipContent.forEach((relativePath, file) => {
          if (!entry && relativePath.split('/').pop().toLowerCase() === PadManiacsJSON.FILENAME) {
            entry = file;
          }
        });
      }
      if (!entry) return this.createEmpty();
      const content = await entry.async("text");
      return this.parse(content);
    } catch (e) {
      return this.createEmpty();
    }
  }
}
