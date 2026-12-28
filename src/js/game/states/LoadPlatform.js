/**
 * @class LoadPlatform
 * @category Game States
 * @summary Initialize platform (Cordova, NW.js) and file system
 * @constructor
 * @description
 * A conditional startup state that runs before any external storage is accessed. When
 * the game is running inside a Cordova environment the Cordova script is injected and
 * the filesystem is created once the device is ready; on NW.js it creates the required
 * directory structure; on other platforms it builds the folder structure immediately.
 * @example
 * // Added to the boot chain so storage directories exist before song loading.
 * game.state.add('LoadPlatform', LoadPlatform);
 * game.state.start('LoadPlatform');
 */
class LoadPlatform {
  /**
   * Detects the current environment: on Cordova it injects cordova.js and waits for
   * the device to be ready, otherwise it builds the folder structure immediately.
   */
  async create() {
    /** @type {ProgressText} Bilingual progress text shown during startup. */
    this.progressText = new ProgressText("");
    
    if (CURRENT_ENVIRONMENT == ENVIRONMENT.CORDOVA && typeof window.cordova == 'undefined') {
      this.loadScript();
      return;
    }

    if (CURRENT_ENVIRONMENT == ENVIRONMENT.PYWEBVIEW) {
      const ready = await FileSystemTools.waitForPyWebView();
      if (!ready) {
        console.warn("[LoadPlatform] pywebview bridge did not become ready; filesystem may be unavailable");
      }
    }

    this.createFolderStructure();
  }
  /**
   * Shows the loading dots, injects the cordova.js script into the page, and registers
   * a back button handler for mobile devices once the Cordova device is ready.
   */
  loadScript() {
    /** @type {LoadingDots} Animated loading indicator dots. */
    this.loadingDots = new LoadingDots();
    
    this.progressText.write(__("Initializing filesystem...||Inicializando Sistema de Archivos..."));

    const script = document.createElement("script");
    script.src = "./cordova/cordova.js";
    document.head.appendChild(script);
    document.addEventListener("deviceready", () => {
      this.createFolderStructure();
      document.addEventListener("backbutton", () => {
        if (game.state.current == "Play") {
          gamepad.press('start');
        } else {
          gamepad.press('b');
        }
      });
    });
  }
  /**
   * Creates the main storage directory along with its addons, screenshots, songs, and
   * editor output subdirectories, then continues to the next startup state.
   * @returns {Promise<void>} Resolves once the folders have been created
   */
  async createFolderStructure() {
    if (CURRENT_ENVIRONMENT == ENVIRONMENT.CORDOVA || CURRENT_ENVIRONMENT == ENVIRONMENT.NWJS || CURRENT_ENVIRONMENT == ENVIRONMENT.PYWEBVIEW || CURRENT_ENVIRONMENT == ENVIRONMENT.NODE_FIREFOX) {
      try {
        /** @type {FileSystemTools} Platform filesystem helper. */
        this.fileSystemTools = new FileSystemTools();
        const fileSystem = this.fileSystemTools;
  
        if (this.progressText) {
          this.progressText.write(__("Initializing filesystem...||Inicializando Sistema de Archivos..."));
        }
  
        const rootDir = await fileSystem.getDirectory("");
        const gameDir = await fileSystem.createDirectory(rootDir, EXTERNAL_DIRECTORY);
  
        await fileSystem.createDirectory(gameDir, ADDONS_DIRECTORY);
        await fileSystem.createDirectory(gameDir, SCREENSHOTS_DIRECTORY);
        await fileSystem.createDirectory(gameDir, SONGS_DIRECTORY);
        await fileSystem.createDirectory(gameDir, EDITOR_OUTPUT_DIRECTORY);
  
        if (CURRENT_ENVIRONMENT === ENVIRONMENT.CORDOVA) {
          return await this.checkFfmpegBundle();
        }
      } catch (error) {
        console.error("[LoadPlatform] Failed to create folder structure:", error);
      }
    }
  
    this.continue();
  }
  
  /**
   * Check if the bundled ffmpeg lib needs to be copied to external folder and copies them
   */
  async checkFfmpegBundle() {
    const fileSystem = this.fileSystemTools;
    
    const gameDir = await fileSystem.getDirectory(EXTERNAL_DIRECTORY);
    
    const ffDir = await fileSystem.createDirectory(gameDir, FF_DIR_NAME);
    
    window.ff_bundle_dir = ffDir.nativeURL || window.ff_dir;
    
    // Check ffmpeg-wasm-lite files 
    const fileNames = [
      "ffmpeg-core.js",
      "ffmpeg-core.wasm",
      "ffmpeg-worker.js"
    ];
    const presentFileNames = [];
    
    const entries = await fileSystem.listFiles(ffDir);
    
    entries.forEach(fileEntry => {
      presentFileNames.push(fileEntry.name);
    });
    
    const filesToCopy = fileNames.filter(n => !presentFileNames.includes(n));
     
    for (const fileName of filesToCopy) {
      const file = await fetch(window.ff_dir + fileName);
      const blob = await file.blob();
      
      this.progressText.write(__(`(Copying|Copiando) ${fileName}`));
      
      await fileSystem.saveFile(ffDir, blob, fileName);
    }
    
    this.continue();
  }

  /**
   * Advances to the LoadAddons state to continue the startup sequence.
   */
  continue() {
    game.state.start("LoadAddons");
  }
}
