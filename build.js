#!/usr/bin/env node

const fs = require('fs');
const path = require('path');
const { exec, execSync } = require('child_process');

class BuildSystem {
  constructor(flags = {}) {
    this.config = {
      srcDir: './src',
      distDir: './dist',
      libDir: './lib',
      flags: {
        debug: false,
        platform: 'all', // 'web', 'cordova', 'nwjs', 'nwjs:<id>', 'extra:<id>', 'all', 'none'
        minify: false,
        zipalign: false,
        noPack: false,
        noWebBase: false,
        ...flags
      }
    };

    // Desktop NW.js release targets (folders inside src/static/).
    // Add entries here to support additional NW.js desktop releases.
    this.nwjsTargets = [
      { id: 'win-x64', dir: 'nw', name: 'NW.js for Windows 10', packageSuffix: 'nwjs-win-x64' },
      { id: 'win-x86', dir: 'nw_ia32', name: 'NW.js for Windows 7', packageSuffix: 'nwjs-win-x86' },
    ];

    // Extra desktop/wrapper targets (folders inside src/static/) that use www/ layout.
    this.extraTargets = [
      { id: 'pywebview-linux', dir: 'pywebview-wrapper', name: 'Linux (pywebview wrapper)', packageSuffix: 'linux-pywebview', platform: 'pywebview' },
      { id: 'node-firefox', dir: 'node-firefox', name: 'Linux (Node+Firefox localhost)', packageSuffix: 'linux-node-firefox', platform: 'node-firefox' },
    ];
    
    // File order for concatenation
    this.fileOrder = [
      // Core modules
      'js/core/lang.js',
      'js/core/constants.js',
      'js/core/environment.js', 
      'js/core/character.js',
      'js/core/account.js',
      'js/core/achievements.js',
      
      // Character System
      'js/character/Character.js',
      'js/character/CharacterDisplay.js',
      'js/character/CharacterCroppedDisplay.js',
      'js/character/CharacterPortrait.js',
      'js/character/CharacterCloseShot.js',
      'js/character/CharacterManager.js',
      'js/character/CharacterSkillSystem.js',
      
      // Achievements System
      'js/achievements/AchievementsManager.js',
      
      // Playlist Manager
      'js/playlist/PlaylistManager.js',
      
      // UI Components
      'js/ui/Text.js',
      'js/ui/Window.js',
      'js/ui/WindowManager.js',
      'js/ui/DialogWindow.js',
      'js/ui/CarouselMenu.js',
      'js/ui/Background.js',
      'js/ui/BackgroundGradient.js',
      'js/ui/CanvasBackground.js',
      'js/ui/FuturisticLines.js',
      'js/ui/LoadingDots.js',
      'js/ui/Logo.js',
      'js/ui/NavigationHint.js',
      'js/ui/ProgressText.js',
      'js/ui/ExperienceBar.js',
      'js/ui/SkillBar.js',
      'js/ui/TextInput.js',
      'js/ui/NumberInput.js',
      'js/ui/NotificationSystem.js',
      'js/ui/Lyrics.js',
      'js/ui/OffsetAssistant.js',
      'js/ui/MouseCursor.js',
      'js/ui/MenuBar.js',
      'js/ui/BarChart.js',
      'js/ui/LineChart.js',
      
      // Filesystem
      'js/filesystem/filesystem.js',
      'js/filesystem/node-filesystem.js',
      'js/filesystem/cordova-filesystem.js',
      'js/filesystem/pywebview-filesystem.js',
      'js/filesystem/node-firefox-filesystem.js',
      'js/filesystem/fallback-filesystem.js',
      
      // Game main
      'js/game/game.js',
      
      // Utils
      'js/utils/ScreenRecorder.js',
      'js/utils/Metronome.js',
      'js/utils/TimeUtils.js',
      'js/utils/BpmDetector.js',
      'js/utils/StepGenerator.js',
      'js/utils/AviTranscoder.js',
      'js/utils/AviTools.js',
      
      // Input
      'js/input/GamepadListener.js',
      'js/input/KeyboardListener.js',
      'js/input/InputManager.js',
      'js/input/Gamepad.js',
      'js/input/AllPads.js',
      'js/input/OnScreenKeyboard.js',
      'js/input/NumericTypeOnScreenKeyboard.js',
      
      // Audio
      'js/audio/BackgroundMusic.js',
      
      // Visualizers
      'js/visualizers/Visualizer.js',
      'js/visualizers/AccurracyVisualizer.js',
      'js/visualizers/AudioVisualizer.js',
      'js/visualizers/BPMVisualizer.js',
      'js/visualizers/FullScreenAudioVisualizer.js',
      
      // Parsers
      'js/parsers/SMFile.js',
      'js/parsers/FileTools.js',
      'js/parsers/PadManiacsJSON.js',
      
      // Addons
      'js/addons/AddonManager.js',
      
      // Game states
      'js/game/states/Boot.js',
      'js/game/states/LanguageSelect.js',
      'js/game/states/Load.js',
      'js/game/states/LoadPlatform.js',
      'js/game/states/LoadAddons.js',
      'js/game/states/LoadLocalSongs.js',
      'js/game/states/LoadExternalSongs.js',
      'js/game/states/LoadSongFolder.js',
      'js/game/states/LoadExternalSongFile.js',
      'js/game/states/Title.js',
      'js/game/states/MainMenu.js',
      'js/game/states/Addons.js',
      'js/game/states/Settings.js',
      'js/game/states/ChartModifiers.js',
      'js/game/states/Keybindings.js',
      'js/game/states/TouchSettings.js',
      'js/game/states/AviSettings.js',
      'js/game/states/FileSelect.js',
      'js/game/states/SongSelect.js',
      'js/game/states/DecodeAvi.js',
      'js/game/states/SongStats.js',
      'js/game/states/CharacterSelect.js',
      'js/game/states/AchievementsMenu.js',
      'js/game/states/StatsMenu.js',
      'js/game/states/Play.js',
      'js/game/states/PlayMulti.js',
      'js/game/states/Results.js',
      'js/game/states/ResultsMulti.js',
      'js/game/states/Playlists.js',
      'js/game/states/Jukebox.js',
      'js/game/states/Editor.js',
      'js/game/states/Credits.js',
      'js/game/states/ErrorScreen.js',

      // Note Rendering and Player
      'js/game/player/ChartRenderer.js',
      'js/game/player/AudioTemperatureMeter.js',
      'js/game/player/Player.js',
      'js/game/player/FirstPlayer.js',
      'js/game/player/SecondPlayer.js',
    ];
  }
  
  log(text, type, error = null) {
    // Colors
    const red = '\x1b[31m';
    const yellow = '\x1b[33m';
    const green = '\x1b[32m';
    const cyan = '\x1b[36m';
    const reset = '\x1b[0m';

    let color = type ? {
      info: cyan,
      success: green,
      warning: yellow,
      error: red
    }[type] : "";
    
    let icon = type ? {
      info: '→ ',
      success: '✓ ',
      warning: '⚠ ',
      error: '✗ '
    }[type] : "";
    
    if (type === 'error' && error) {
      console.error(color + icon + text + reset, error);
    } else {
      console.log(color + icon + text + reset);
    }
  }

  getPackageInfo() {
    try {
      const packagePath = './package.json';
      if (fs.existsSync(packagePath)) {
        return JSON.parse(fs.readFileSync(packagePath, 'utf8'));
      }
    } catch (error) {
      this.log('Could not read package.json, using defaults', 'warning');
    }
    
    return {
      version: '1.0.0',
      name: 'padmaniacs'
    };
  }

  getLicenseHeader(platform) {
    return `/**
 * PadManiacs Rhythm Game
 * Copyright ${this.copyright}
 * Licensed under the GNU GPL v3+ with attribution (see LICENSE file for full terms)
 * 
 * Source: https://github.com/RetoraDev/PadManiacs
 * Version: ${this.versionName}
 * Build: ${new Date().toLocaleString()}
 * Platform: ${this.getPlatformDisplayName(platform)}
 * Debug: ${this.config.flags.debug}
 * Minified: ${this.config.flags.minify}
 */`;
  }

  getNwjsTargets() {
    return this.nwjsTargets || [];
  }
  
  getNwjsTarget(id) {
    return this.getNwjsTargets().find(t => t.id === id) || null;
  }

  getExtraTargets() {
    return this.extraTargets || [];
  }

  getExtraTarget(id) {
    return this.getExtraTargets().find(t => t.id === id) || null;
  }

  parseNwjsPlatform(platform) {
    if (platform === 'nwjs') return { all: true, target: null };
    if (typeof platform === 'string' && platform.startsWith('nwjs:')) {
      const id = platform.slice('nwjs:'.length);
      return { all: false, target: this.getNwjsTarget(id), id };
    }
    return null;
  }

  parseExtraPlatform(platform) {
    if (platform === 'extra') return { all: true, target: null };
    if (typeof platform === 'string' && platform.startsWith('extra:')) {
      const id = platform.slice('extra:'.length);
      return { all: false, target: this.getExtraTarget(id), id };
    }
    return null;
  }

  getPlatformDisplayName(platform) {
    const nw = this.parseNwjsPlatform(platform);
    if (nw) {
      if (nw.all) return 'Desktop (All NW.js Targets)';
      return nw.target ? nw.target.name : `NW.js (${nw.id || 'unknown'})`;
    }
    const extra = this.parseExtraPlatform(platform);
    if (extra) {
      if (extra.all) return 'Desktop (All Extra Targets)';
      return extra.target ? extra.target.name : `Extra (${extra.id || 'unknown'})`;
    }
    const platformMap = {
      'none': 'Development',
      'web': 'Web',
      'cordova': 'Android (Cordova)',
      'pywebview': 'Linux (pywebview wrapper)',
      'nwjs': 'Desktop (All NW.js Targets)',
      'extra': 'Desktop (All Extra Targets)',
      'all': 'All Platforms'
    };
    return platformMap[platform] || platform;
  }
  
  setInfo() {
    this.packageInfo = this.getPackageInfo();
    this.versionName = `v${this.packageInfo.version + (this.config.flags.platform === 'none' || this.config.flags.debug ? " dev" : "")}`;
    this.copyright = `(C) RETORA ${new Date().getFullYear()}`;
  }

  parseFlags(args) {
    if (!args) args = process.argv.slice(2);
    args.forEach(arg => {
      if (arg === '--debug') this.config.flags.debug = true;
      if (arg === '--dev') this.config.flags.platform = 'none';
      if (arg === '--none') this.config.flags.platform = 'none';
      if (arg === '--cordova') this.config.flags.platform = 'cordova';
      if (arg === '--zipalign') this.config.flags.zipalign = true;
      if (arg === '--nwjs') this.config.flags.platform = 'nwjs';
      if (arg.startsWith('--nwjs:')) this.config.flags.platform = arg.slice(2); // nwjs:<id>
      if (arg === '--extra') this.config.flags.platform = 'extra';
      if (arg.startsWith('--extra:')) this.config.flags.platform = arg.slice(2); // extra:<id>
      if (arg === '--web') this.config.flags.platform = 'web';
      if (arg === '--all') this.config.flags.platform = 'all';
      if (arg === '--minify') this.config.flags.minify = true;
      if (arg === '--no-pack' || arg === '--nopack') this.config.flags.noPack = true;
      if (arg === '--no-web-base') this.config.flags.noWebBase = true;
    });
  }

  ensureDir(dir) {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }

  readFile(filePath) {
    try {
      return fs.readFileSync(filePath, 'utf8');
    } catch (error) {
      this.log(`Could not read ${filePath}`, 'warning');
      return '';
    }
  }

  processFileContent(content, filePath, platform) {
    // Dynamic replacements based on file type
    if (filePath === 'js/core/constants.js') {
      // Replace version with package.json version
      content = content
        .replace(
          'const COPYRIGHT = "%";',
          `const COPYRIGHT = "${this.copyright}";`
        )
        .replace(
          'const VERSION = "%";',
          `const VERSION = "${this.versionName}";`
        )
        .replace(
          'window.DEBUG = %;',
          `window.DEBUG = ${this.config.flags.debug};`
        );
    } else if (filePath === 'js/core/environment.js') {
      // Replace environment based on build platform
      const envMap = {
        'none': 'ENVIRONMENT.UNKNOWN',
        'web': 'ENVIRONMENT.WEB',
        'cordova': 'ENVIRONMENT.CORDOVA',
        'nwjs': 'ENVIRONMENT.NWJS',
        'pywebview': 'ENVIRONMENT.PYWEBVIEW',
        'node-firefox': 'ENVIRONMENT.NODE_FIREFOX'
      };
      let resolvedPlatform = platform;
      if (this.parseNwjsPlatform(platform)) resolvedPlatform = 'nwjs';
      const extra = this.parseExtraPlatform(platform);
      if (extra) resolvedPlatform = (extra.target && extra.target.platform) ? extra.target.platform : 'pywebview';
      const currentEnv = envMap[resolvedPlatform] || 'ENVIRONMENT.WEB';
      content = content.replace(
        'const CURRENT_ENVIRONMENT = %;',
        `const CURRENT_ENVIRONMENT = ${currentEnv};`
      );
    }
    
    // Add file header comment for debugging
    if (this.config.flags.debug) {
      content = `\n\n// ======== ${filePath} ========\n` + content;
    }
    
    return content;
  }

  async minifyCode(code, platform) {
    if (!this.config.flags.minify) {
      return code;
    }

    try {
      // Import terser from lib folder
      const terser = require(this.config.libDir + '/terser.js');

      const minified = await terser.minify(code, {
        mangle: {
          toplevel: false,
          properties: false,
          keep_fnames: false,
          keep_classnames: false
        }
      });
      
      if (minified.error) {
        this.log('Minification error:', 'warning', minified.error);
        return this.getLicenseHeader(platform) + '\n\n' + code;
      }
      
      return this.getLicenseHeader(platform) + '\n\n' + minified.code;
    } catch (error) {
      this.log('Minification failed, using original code:', 'warning', error.message);
      return this.getLicenseHeader(platform) + '\n\n' + code;
    }
  }

  async concatenateFiles(platform) {
    this.log(`Concatenating JavaScript files for ${this.getPlatformDisplayName(platform)}...`, 'info');
    
    let output = '';
    
    // Process all files in order
    for (const relativePath of this.fileOrder) {
      let fullPath;
      
      // Check if file is in lib or src
      if (relativePath.startsWith('lib/')) {
        fullPath = path.join(this.config.libDir, relativePath.replace('lib/', ''));
      } else {
        fullPath = path.join(this.config.srcDir, relativePath);
      }
      
      if (fs.existsSync(fullPath)) {
        const content = this.readFile(fullPath);
        const processedContent = this.processFileContent(content, relativePath, platform);
        const newLine = processedContent.endsWith('\n') ? '\n' : '\n\n';
        output += processedContent + newLine;
        this.log(`Processed ${relativePath}`, 'success');
      } else {
        this.log(`File not found: ${fullPath}`, 'warning');
      }
    }
    
    if (this.config.flags.minify) {
      this.log('Minifying code...', 'info');
      return await this.minifyCode(output, platform);
    } else {
      return this.getLicenseHeader(platform) + '\n\n' + output;
    }
  }

  copyAssets() {
    this.log('Copying assets...', 'info');
    
    const assetsSrc = path.join(this.config.srcDir, 'assets');
    const assetsDest = path.join(this.config.distDir, 'assets');
    
    if (fs.existsSync(assetsSrc)) {
      this.copyDir(assetsSrc, assetsDest);
      this.log('Assets copied', 'success');
    }
  }

  copyCSS() {
    this.log('Copying CSS...', 'info');
    
    const cssSrc = path.join(this.config.srcDir, 'css');
    const cssDest = path.join(this.config.distDir, 'css');
    
    if (fs.existsSync(cssSrc)) {
      this.copyDir(cssSrc, cssDest);
      this.log('CSS copied', 'success');
    }
  }

  copyLibFiles(platform = 'web') {
    this.log('Copying lib files...', 'info');
    
    const libDest = path.join(this.config.distDir, 'lib');
    this.ensureDir(libDest);
    
    const includeLocalWebLibs = platform !== 'web';
    if (includeLocalWebLibs) {
      // Copy Phaser to lib folder
      const phaserLib = this.config.flags.debug ? 'phaser.js' : 'phaser.min.js';
      const phaserSrc = path.join(this.config.libDir, phaserLib);
      const phaserDest = path.join(libDest, phaserLib);
      if (fs.existsSync(phaserSrc)) {
        fs.copyFileSync(phaserSrc, phaserDest);
        this.log(`${phaserLib} copied to lib/`, 'success');
      }
      
      // Copy eruda.js to lib folder
      const erudaSrc = path.join(this.config.libDir, 'eruda.js');
      const erudaDest = path.join(libDest, 'eruda.js');
      if (fs.existsSync(erudaSrc)) {
        fs.copyFileSync(erudaSrc, erudaDest);
        this.log('eruda.js copied to lib/', 'success');
      }
      
      // Copy jszip.js
      const jszipSrc = path.join(this.config.libDir, 'jszip.js');
      const jszipDest = path.join(libDest, 'jszip.js');
      if (fs.existsSync(jszipSrc)) {
        fs.copyFileSync(jszipSrc, jszipDest);
        this.log('jszip.js copied to lib/', 'success');
      }
    } else {
      for (const lib of ['phaser.js', 'phaser.min.js', 'jszip.js', 'eruda.js']) {
        const p = path.join(libDest, lib);
        if (fs.existsSync(p)) fs.rmSync(p);
      }
      this.log('Skipping local phaser/jszip/eruda for web dist (CDN used)', 'info');
    }
    
    // Copy FFmpeg.wasm lite (AVI bgvideo decoding) to lib/ffmpeg
    const ffmpegSrc = path.join(this.config.libDir, 'ffmpeg');
    const ffmpegDest = path.join(libDest, 'ffmpeg');
    if (fs.existsSync(ffmpegSrc)) {
      this.copyDir(ffmpegSrc, ffmpegDest);
      this.log('ffmpeg copied to lib/ffmpeg', 'success');
    }
  }

  copyLocalWebRuntimeLibs(destLibDir) {
    this.ensureDir(destLibDir);
    const libs = [this.config.flags.debug ? 'phaser.js' : 'phaser.min.js', 'jszip.js', 'eruda.js'];
    for (const lib of libs) {
      const src = path.join(this.config.libDir, lib);
      if (fs.existsSync(src)) fs.copyFileSync(src, path.join(destLibDir, lib));
    }
  }

  writeIndexHTML(destHtmlPath, platform) {
    const htmlSrc = path.join(this.config.srcDir, 'index.html');
    let htmlContent = fs.existsSync(htmlSrc)
      ? fs.readFileSync(htmlSrc, 'utf8')
      : this.getMinimalIndexHtml();

    htmlContent = htmlContent.replace(/<script src="[^"]*"><\/script>\s*/g, '');
    const libScriptTags = this.getLibScriptTags(platform);
    const gameScriptTag = '  <script src="./js/game.js"></script>\n';
    htmlContent = htmlContent.replace(/(<head>[\s\S]*?)(<\/head>)/, `$1\n${libScriptTags}$2`);
    if (htmlContent.includes('</body>')) {
      htmlContent = htmlContent.replace('</body>', `${gameScriptTag}</body>`);
    } else {
      htmlContent += `\n${gameScriptTag}`;
    }
    if (this.config.flags.debug) {
      htmlContent = htmlContent.replace('</body>', this.getDebugScript() + '\n</body>');
    }
    fs.writeFileSync(destHtmlPath, htmlContent);
  }

  ensureLocalRuntimeForPackage(wwwDir, platform = 'nwjs') {
    this.copyLocalWebRuntimeLibs(path.join(wwwDir, 'lib'));
    this.writeIndexHTML(path.join(wwwDir, 'index.html'), platform);
  }

  copyStaticFiles() {
    this.log('Copying static files...', 'info');
    
    // Copy favicon.png from src
    const faviconPngSrc = path.join(this.config.srcDir, 'favicon.png');
    const faviconPngDest = path.join(this.config.distDir, 'favicon.png');
    if (fs.existsSync(faviconPngSrc)) {
      fs.copyFileSync(faviconPngSrc, faviconPngDest);
      this.log('favicon.png copied', 'success');
    }
    
    // Copy favicon.ico from src
    const faviconIcoSrc = path.join(this.config.srcDir, 'favicon.ico');
    const faviconIcoDest = path.join(this.config.distDir, 'favicon.ico');
    if (fs.existsSync(faviconIcoSrc)) {
      fs.copyFileSync(faviconIcoSrc, faviconIcoDest);
      this.log('favicon.ico copied', 'success');
    }
    
    // Copy icon.png from src (para PWA y NW.js)
    const iconPngSrc = path.join(this.config.srcDir, 'icon.png');
    const iconPngDest = path.join(this.config.distDir, 'icon.png');
    if (fs.existsSync(iconPngSrc)) {
      fs.copyFileSync(iconPngSrc, iconPngDest);
      this.log('icon.png copied', 'success');
    }
    
    // También copiar a la carpeta icons/ si existe para PWA
    const iconsDestDir = path.join(this.config.distDir, 'icons');
    if (fs.existsSync(iconPngSrc) && !fs.existsSync(iconPngDest)) {
      this.ensureDir(iconsDestDir);
      fs.copyFileSync(iconPngSrc, path.join(iconsDestDir, 'icon-192.png'));
      fs.copyFileSync(iconPngSrc, path.join(iconsDestDir, 'icon-512.png'));
      this.log('icon.png copied to icons/ for PWA', 'success');
    }
    
    // Fallback: copy root favicon if exists and src ones don't
    const rootFaviconPng = './favicon.png';
    if (fs.existsSync(rootFaviconPng) && !fs.existsSync(faviconPngDest)) {
      fs.copyFileSync(rootFaviconPng, faviconPngDest);
      this.log('fallback favicon.png copied from root', 'success');
    }
    
    const rootFaviconIco = './favicon.ico';
    if (fs.existsSync(rootFaviconIco) && !fs.existsSync(faviconIcoDest)) {
      fs.copyFileSync(rootFaviconIco, faviconIcoDest);
      this.log('fallback favicon.ico copied from root', 'success');
    }
    
    const rootIconPng = './icon.png';
    if (fs.existsSync(rootIconPng) && !fs.existsSync(iconPngDest)) {
      fs.copyFileSync(rootIconPng, iconPngDest);
      this.log('fallback icon.png copied from root', 'success');
    }
  }
  
  getLibScriptTags(platform) {
    if (platform === 'web') {
      return '' +
        '  <script src="https://cdn.jsdelivr.net/npm/phaser-ce@2.20.2/build/phaser.min.js"></script>\n' +
        '  <script src="https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js"></script>\n' +
        '  <script src="https://cdn.jsdelivr.net/npm/eruda@3.4.1/eruda.js"></script>\n';
    }
    const phaserLib = this.config.flags.debug ? 'phaser.js' : 'phaser.min.js';
    return '' +
      `  <script src="./lib/${phaserLib}"></script>\n` +
      '  <script src="./lib/jszip.js"></script>\n' +
      '  <script src="./lib/eruda.js"></script>\n';
  }

  processIndexHTML(platform) {
    this.log(`Processing index.html for ${this.getPlatformDisplayName(platform)}...`, 'info');
    this.writeIndexHTML(path.join(this.config.distDir, 'index.html'), platform);
    this.log('index.html processed', 'success');
  }
  
  getDebugScript(forceDebug) {
    return `
  <script>
    ${forceDebug ? `window.DEBUG = true; // Forced debug mode` : `
    // Auto-enable debug mode if URL has debug parameter
    if (location.search.includes('debug')) {
      window.DEBUG = true;
    }`}
    
    // Debug initialization
    if (typeof window.eruda !== 'undefined' && (window.DEBUG || location.search.includes('debug'))) {
      eruda.init({
        tool: ['console', 'elements', 'resources', 'network', 'snippets',]
      });
      
      const snippets = eruda.get('snippets');
      snippets.clear();
      
      // Debug utilities
      snippets.add("Start Recording", () => {
        if (window.game && game.recorder) {
          game.recorder.start();
        } else {
          console.warn('Game not initialized yet');
        }
      }, "Start recording the game");
      
      snippets.add("Stop Recording", () => {
        if (window.game && game.recorder) {
          game.recorder.stop();
        }
      }, "Stop recording and save video");
      
      snippets.add("Record Next Game", () => {
        window.recordNextGame = true;
        console.log('Recording will start on next game');
      }, "Start recording next song, stop when it ends");
      
      snippets.add("Take Screenshot", () => {
        if (window.game && game.recorder) {
          game.recorder.screenshot();
        }
      }, "Take a screenshot");
      
      snippets.add("Auto Screenshots", () => {
        const screenshot = () => {
          if (window.game && game.recorder) {
            game.recorder.screenshot();
            setTimeout(screenshot, Phaser.Math.between(5000, 20000));
          }
        };
        screenshot();
      }, "Take screenshots randomly every 5-20 seconds");
      
      snippets.add("Add FPS Counter", () => {
        if (window.game) {
          addFpsText();
        }
      }, "Displays performance information");

      snippets.add("Toggle UNLOCK_ALL_CLOTHES", () => {
        window.UNLOCK_ALL_CLOTHES = !window.UNLOCK_ALL_CLOTHES;
        notifications.show(window.UNLOCK_ALL_CLOTHES ? "All clothes unlocked!" : "Unlock status back to normal", 1000);
      }, "Toggles the state of temporary clothes unlock");
      
      snippets.add("Reload Game", () => {
        location.reload();
      }, "Reload the game");

      snippets.add("Force First Run", () => {
        Account.firstRun = true;
        saveAccount();
        location.reload();
      }, "Reload the game with Account.firstRun = true");
      
      snippets.add("Destroy Eruda", () => {
        eruda.destroy();
      }, "Remove debug panel");
      
      console.log('PadManiacs Debug Mode Active');
    }
  </script>`;
  }
  
  getMinimalIndexHtml() {
    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0, user-scalable=no">
  <title>PadManiacs</title>
  <link rel="stylesheet" href="./css/style.css">
  <link rel="icon" href="./favicon.png">
  <script src="./lib/${this.config.flags.debug ? 'phaser.js' : 'phaser.min.js'}"></script>
</head>
<body>
  <div id="game"></div>
  <div id="controller" style="display: none;">
    <div id="controller_dpad">
      <div id="controller_left"></div>
      <div id="controller_right"></div>
      <div id="controller_up"></div>
      <div id="controller_down"></div>
    </div>
    <div id="controller_rhythm_pad">
      <div id="controller_rhythm_left" class="capsuleBtn rhythm"></div>
      <div id="controller_rhythm_down" class="capsuleBtn rhythm"></div>
      <div id="controller_rhythm_up" class="capsuleBtn rhythm"></div>
      <div id="controller_rhythm_right" class="capsuleBtn rhythm"></div>
    </div>
    <div id="controller_select" class="capsuleBtn">Select</div>
    <div id="controller_start" class="capsuleBtn">Start</div>
    <div id="controller_b" class="roundBtn">B</div>
    <div id="controller_a" class="roundBtn">A</div>
  </div>
  <div id="debug"></div>
  <script src="./js/game.js"></script>
</body>
</html>`;
  }

  copyDir(src, dest, exclude = []) {
    this.ensureDir(dest);
    
    const items = fs.readdirSync(src);
    
    items.forEach(item => {
      const srcPath = path.join(src, item);
      const destPath = path.join(dest, item);
      
      // Check if item should be excluded using wildcard matching
      let shouldExclude = false;
      
      for (const pattern of exclude) {
        if (pattern.includes('*')) {
          // Convert wildcard pattern to regex
          const regexPattern = pattern
            .replace(/\*/g, '.*')
            .replace(/\?/g, '.');
          const regex = new RegExp(`^${regexPattern}$`);
          
          if (regex.test(item)) {
            shouldExclude = true;
            break;
          }
        } else {
          // Exact match
          if (item === pattern) {
            shouldExclude = true;
            break;
          }
        }
      }
      
      if (!shouldExclude) {
        if (fs.statSync(srcPath).isDirectory()) {
          this.copyDir(srcPath, destPath, exclude);
        } else {
          fs.copyFileSync(srcPath, destPath);
        }
      }
    });
  }

  hasZip() {
    try {
      execSync('zip --help', { stdio: 'ignore' });
      return true;
    } catch {
      return false;
    }
  }

  has7Zip() {
    try {
      execSync('7z --help', { stdio: 'ignore' });
      return true;
    } catch {
      return false;
    }
  }

  hasApkSigner() {
    try {
      execSync('apksigner --help', { stdio: 'ignore' });
      return true;
    } catch {
      return false;
    }
  }
  
  hasZipAlign() {
    try {
      exec('zipalign', { stdio: 'ignore' });
      return true;
    } catch (err) {
      return false;
    }
  }

  createZipArchive(sourceDir, outputFile) {
    if (this.config.flags.noPack) {
      this.log(`Skipping zip (--no-pack): ${sourceDir}`, 'info');
      return true;
    }
    this.log(`Creating zip: ${sourceDir} → ${outputFile}`, 'info');
    try {
      if (this.hasZip()) {
        execSync(`zip -r -9 "${outputFile}" .`, { cwd: sourceDir, stdio: 'inherit' });
        this.log(`Created ${outputFile}`, 'success');
        return true;
      } else {
        this.log('zip command not available', 'warning');
        return false;
      }
    } catch (error) {
      this.log(`Failed to create zip: ${error.message}`, 'warning');
      return false;
    }
  }

  create7zArchive(sourceDir, outputFile) {
    if (this.config.flags.noPack) {
      this.log(`Skipping 7z archive (--no-pack): ${sourceDir}`, 'info');
      return true;
    }
    this.log(`Creating 7z archive: ${sourceDir} → ${outputFile}`, 'info');
    try {
      if (this.has7Zip()) {
        execSync(`7z a -t7z -m0=lzma2 -mx=9 -mfb=64 -md=32m -ms=on -mmt=on -y "${outputFile}" .`, { 
          cwd: sourceDir, 
          stdio: 'inherit' 
        });
        this.log(`Created ${outputFile}`, 'success');
        return true;
      } else {
        this.log('7z command not available', 'warning');
        return false;
      }
    } catch (error) {
      this.log(`Failed to create 7z archive: ${error.message}`, 'warning');
      return false;
    }
  }

  zipAlignAndroidAPK(apkPath, outputPath) {
    this.log(`Applying Zip alignment: ${apkPath} → ${outputPath}`, 'info');
    
    try {
      if (this.hasZipAlign()) {
        execSync(`zipalign -f '4' ${apkPath} ${outputPath}`, {
          stdio: 'inherit'
        });
        this.log(`Zip alignment success: ${outputPath}`, 'success');
        return true;
      } else {
        this.log('zipalign not available. Please install Android SDK Build Tools.', 'error');
        return false;
      }
    } catch (error) {
      this.log(`Failed to zipalign APK: ${error.message}`, 'error');
      return false;
    }
  }
  
  signAndroidAPK(apkPath, outputPath) {
    this.log(`Signing Android APK: ${apkPath} → ${outputPath}`, 'info');
    
    const signkeyPath = path.join(this.config.srcDir, 'static/android_app/signkey.keystore');
    if (!fs.existsSync(signkeyPath)) {
      this.log('Signkey not found at: ' + signkeyPath, 'error');
      return false;
    }

    try {
      if (this.hasApkSigner()) {
        execSync(`apksigner sign --ks "${signkeyPath}" --ks-pass pass:ProjectHarmony --ks-key-alias retora --out "${outputPath}" "${apkPath}"`, {
          stdio: 'inherit'
        });
        this.log(`Signed APK: ${outputPath}`, 'success');
        return true;
      } else {
        this.log('apksigner not available. Please install Android SDK Build Tools.', 'error');
        return false;
      }
    } catch (error) {
      this.log(`Failed to sign APK: ${error.message}`, 'error');
      return false;
    }
  }

  async buildWeb() {
    this.log('Building web platform...', 'info');
    
    if (this.config.flags.noPack) {
      this.log('Skipping web packaging (--no-pack); dist/ contains the web build', 'info');
      return;
    }
    
    // Create temporary web build directory
    const tempWebDir = path.join(this.config.distDir, 'temp', 'web');
    this.ensureDir(tempWebDir);
    
    // Copy only web files to temp directory (no cordova, no platform builds)
    this.copyDir(this.config.distDir, tempWebDir, ['www.zip', 'padmaniacs-*.zip', '*.apk', '*.apk.idsig', 'temp', 'cordova']);
    this.ensureLocalRuntimeForPackage(tempWebDir, 'nwjs');
    
    // Create www.zip from temp web build
    const webZipPath = '../../www.zip';
    if (this.createZipArchive(tempWebDir, webZipPath)) {
      this.log('Web platform build complete', 'success');
    } else {
      this.log('Web platform build failed - zip command unavailable', 'warning');
    }
    
    // Clean up temp directory
    fs.rmSync(path.join(this.config.distDir, 'temp'), { recursive: true });
  }
  
  async buildNWJS(targetId = null) {
    const targets = targetId ? [this.getNwjsTarget(targetId)].filter(Boolean) : this.getNwjsTargets();
    if (!targets.length) {
      this.log(`No NW.js targets configured${targetId ? ` for id "${targetId}"` : ''}`, 'warning');
      return;
    }

    for (const target of targets) {
      await this.buildNWJSTarget(target);
    }
  }

  async buildNWJSTarget(target) {
    this.log(`Building desktop target: ${target.name} (${target.id})...`, 'info');

    const nwStatic = path.join(this.config.srcDir, 'static', target.dir);
    if (!fs.existsSync(nwStatic)) {
      this.log(`Desktop static files not found for ${target.id} at: ${nwStatic}`, 'warning');
      return;
    }

    const tempNwDir = path.join(this.config.distDir, 'temp', 'nw', target.id);
    this.ensureDir(tempNwDir);

    this.copyDir(nwStatic, tempNwDir, [".placeholder"]);

    const packageJsonPath = path.join(tempNwDir, 'package.json');
    if (fs.existsSync(packageJsonPath)) {
      try {
        const packageContent = fs.readFileSync(packageJsonPath, 'utf8');
        const updatedContent = packageContent.replace(/"version"\s*:\s*"[^"]*"/, `"version": "${this.packageInfo.version}"`);
        fs.writeFileSync(packageJsonPath, updatedContent);
        this.log(`Set package.json version for ${target.id}: ${this.packageInfo.version}`, 'success');
      } catch (error) {
        this.log(`Failed to set package.json version for ${target.id}`, 'warning');
        console.error(error);
      }
    }

    const jsDest = path.join(tempNwDir, 'www/js');
    this.ensureDir(jsDest);
    const nwjsGameJS = await this.concatenateFiles('nwjs');
    fs.writeFileSync(path.join(jsDest, 'game.js'), nwjsGameJS);

    this.copyDir(this.config.distDir, path.join(tempNwDir, 'www'), ['www.zip', 'padmaniacs-*.zip', '*.apk', '*.apk.idsig', 'temp', 'cordova', 'js']);
    this.ensureLocalRuntimeForPackage(path.join(tempNwDir, 'www'), 'nwjs');

    if (this.config.flags.noPack) {
      const explodedDir = path.join(this.config.distDir, 'nw', target.id);
      this.copyDir(tempNwDir, explodedDir);
      this.log(`Skipping desktop packaging for ${target.id} (--no-pack); staged to dist/nw/${target.id}/`, 'info');
    } else {
      const nwZipName = `padmaniacs-v${this.packageInfo.version}-${target.packageSuffix || target.id}.zip`;
      const nwZipPath = `../../../${nwZipName}`;
      if (this.createZipArchive(tempNwDir, nwZipPath)) {
        this.log(`Desktop target build complete: ${target.name}`, 'success');
      } else {
        this.log(`Desktop target build failed for ${target.id} - zip command unavailable`, 'warning');
      }
    }

    fs.rmSync(path.join(this.config.distDir, 'temp', 'nw', target.id), { recursive: true, force: true });
    try { fs.rmdirSync(path.join(this.config.distDir, 'temp', 'nw')); } catch (e) {}
    try { fs.rmdirSync(path.join(this.config.distDir, 'temp')); } catch (e) {}
  }

  async buildExtra(targetId = null) {
    const targets = targetId ? [this.getExtraTarget(targetId)].filter(Boolean) : this.getExtraTargets();
    if (!targets.length) {
      this.log(`No extra targets configured${targetId ? ` for id "${targetId}"` : ''}`, 'warning');
      return;
    }
    for (const target of targets) {
      await this.buildExtraTarget(target);
    }
  }

  async buildExtraTarget(target) {
    this.log(`Building extra target: ${target.name} (${target.id})...`, 'info');

    const staticDir = path.join(this.config.srcDir, 'static', target.dir);
    if (!fs.existsSync(staticDir)) {
      this.log(`Extra static files not found for ${target.id} at: ${staticDir}`, 'warning');
      return;
    }

    const tempDir = path.join(this.config.distDir, 'temp', 'extra', target.id);
    this.ensureDir(tempDir);
    this.copyDir(staticDir, tempDir, [".placeholder"]);

    const jsDest = path.join(tempDir, 'www/js');
    this.ensureDir(jsDest);
    const platform = target.platform || 'pywebview';
    const gameJS = await this.concatenateFiles(platform);
    fs.writeFileSync(path.join(jsDest, 'game.js'), gameJS);

    this.copyDir(this.config.distDir, path.join(tempDir, 'www'), ['www.zip', 'padmaniacs-*.zip', '*.apk', '*.apk.idsig', 'temp', 'cordova', 'js', 'nw', 'extra']);
    this.ensureLocalRuntimeForPackage(path.join(tempDir, 'www'), platform);

    if (this.config.flags.noPack) {
      const explodedDir = path.join(this.config.distDir, 'extra', target.id);
      this.copyDir(tempDir, explodedDir);
      this.log(`Skipping extra packaging for ${target.id} (--no-pack); staged to dist/extra/${target.id}/`, 'info');
    } else {
      const zipName = `padmaniacs-v${this.packageInfo.version}-${target.packageSuffix || target.id}.zip`;
      const zipPath = `../../../${zipName}`;
      if (this.createZipArchive(tempDir, zipPath)) {
        this.log(`Extra target build complete: ${target.name}`, 'success');
      } else {
        this.log(`Extra target build failed for ${target.id} - zip command unavailable`, 'warning');
      }
    }

    fs.rmSync(path.join(this.config.distDir, 'temp', 'extra', target.id), { recursive: true, force: true });
    try { fs.rmdirSync(path.join(this.config.distDir, 'temp', 'extra')); } catch (e) {}
    try { fs.rmdirSync(path.join(this.config.distDir, 'temp')); } catch (e) {}
  }
  
  async buildAndroid() {
    this.log('Building Android platform...', 'info');
    
    const androidStatic = path.join(this.config.srcDir, 'static/android_app');
    if (fs.existsSync(androidStatic)) {
      // Create temporary Android build directory
      const tempAndroidDir = path.join(this.config.distDir, 'temp', 'android');
      this.ensureDir(tempAndroidDir);
      
      // Copy Android app structure to temp directory
      this.copyDir(androidStatic, tempAndroidDir, [".placeholder", 'signkey.keystore']);
      
      // Create platform-specific game.js for Android
      const wwwDest = path.join(tempAndroidDir, 'assets/www');
      this.ensureDir(wwwDest);
      const jsDest = path.join(wwwDest, 'js');
      this.ensureDir(jsDest);
      const androidGameJS = await this.concatenateFiles('cordova');
      fs.writeFileSync(path.join(jsDest, 'game.js'), androidGameJS);
      
      // Copy other web files to Android www folder
      this.copyDir(this.config.distDir, wwwDest, ['www.zip', 'padmaniacs-*.zip', '*.apk', '*.apk.idsig', 'temp', 'js']);
      this.ensureLocalRuntimeForPackage(wwwDest, 'cordova');
      
      // Copy cordova files specifically for Android
      const cordovaStatic = path.join(this.config.srcDir, 'static/cordova');
      const cordovaDest = path.join(wwwDest, 'cordova');
      if (fs.existsSync(cordovaStatic)) {
        this.copyDir(cordovaStatic, cordovaDest);
        this.log('Cordova files copied for Android build', 'success');
      }
      
      if (this.config.flags.noPack) {
        // Keep an exploded, inspectable Android project in dist/android/
        // instead of producing (and signing) an APK.
        const explodedDir = path.join(this.config.distDir, 'android');
        this.copyDir(tempAndroidDir, explodedDir);
        fs.rmSync(path.join(this.config.distDir, 'temp'), { recursive: true });
        this.log('Skipping Android packaging (--no-pack); staged to dist/android/', 'info');
        this.log('Android platform build complete', 'success');
        return;
      } else {
        // First create unsigned APK using zip from temp directory
        const unsignedUnalignedApkName = `padmaniacs-v${this.packageInfo.version}-android-unsigned-unaligned.apk`;
        const unsignedUnalignedApkPath = path.join(this.config.distDir, unsignedUnalignedApkName);
        
        if (this.createZipArchive(tempAndroidDir, `../../${unsignedUnalignedApkName}`)) {
          // Apply zipalign
          let unsignedApkName = `padmaniacs-v${this.packageInfo.version}-android-unsigned.apk`;
          let unsignedApkPath  = path.join(this.config.distDir, unsignedApkName);
          
          if (this.config.flags.zipalign) {
            if (this.zipAlignAndroidAPK(unsignedUnalignedApkPath, unsignedApkPath)) {
              // Clean up build artifacts
              fs.unlinkSync(unsignedUnalignedApkPath);
            } else {
              this.log('Could not apply zipalign to APK', 'warning');
            }
          } else {
            unsignedApkName = unsignedUnalignedApkName;
            unsignedApkPath = unsignedUnalignedApkPath;
          }
          
          // Sign the APK
          const signedApkName = `padmaniacs-v${this.packageInfo.version}-android.apk`;
          const signedApkPath = path.join(this.config.distDir, signedApkName);
  
          if (this.signAndroidAPK(unsignedApkPath, signedApkPath)) {
            // Clean up build artifacts
            fs.unlinkSync(unsignedApkPath);
          } else {
            this.log('Could not apply signature to APK', 'warning');
          }
          
          this.log('Android platform build complete', 'success');
        } else {
          this.log('Android platform build failed - zip command unavailable', 'warning');
        }
      }
      
      // Clean up temp directory
      fs.rmSync(path.join(this.config.distDir, 'temp'), { recursive: true });
    } else {
      this.log('Android static files not found at: ' + androidStatic, 'warning');
    }
  }
  
  async buildForPlatform() {
    const platform = this.config.flags.platform;
    const nw = this.parseNwjsPlatform(platform);
    const extra = this.parseExtraPlatform(platform);

    if (platform === 'all') {
      await this.buildBaseFiles('web');
      await this.buildAndroid();
      await this.buildNWJS();
      await this.buildExtra();
      await this.buildWeb();
      return;
    }
    if (platform === 'web') {
      await this.buildBaseFiles('web');
      await this.buildWeb();
      return;
    }
    if (nw) {
      if (!nw.all && !nw.target) {
        this.log(`Unknown NW.js target: ${nw.id}`, 'error');
        process.exit(1);
      }
      await this.buildBaseFiles('nwjs');
      await this.buildNWJS(nw.all ? null : nw.target.id);
      await this.finalizeWebDist('nwjs');
      return;
    }
    if (extra) {
      if (!extra.all && !extra.target) {
        this.log(`Unknown extra target: ${extra.id}`, 'error');
        process.exit(1);
      }
      const basePlatform = (!extra.all && extra.target && extra.target.platform) ? extra.target.platform : 'pywebview';
      await this.buildBaseFiles(basePlatform);
      await this.buildExtra(extra.all ? null : extra.target.id);
      await this.finalizeWebDist(basePlatform);
      return;
    }
    if (platform === 'cordova') {
      await this.buildBaseFiles('cordova');
      await this.buildAndroid();
      await this.finalizeWebDist('cordova');
      return;
    }
    if (platform === 'none') {
      await this.buildBaseFiles('none');
      this.log('Development build complete', 'success');
      return;
    }

    this.log(`Unknown platform: ${platform}`, 'error');
    process.exit(1);
  }
  
  async finalizeWebDist(platform) {
    if (this.config.flags.noWebBase) {
      this.log(`Re-staging dist/ as ${this.getPlatformDisplayName(platform)} (--no-web-base)`, 'info');
      await this.buildBaseFiles(platform);
      return;
    }
    await this.buildBaseFiles('web');
    this.log('dist/ restored to the web platform build', 'success');
  }

  async buildBaseFiles(platform) {
    this.log(`Building base files for ${this.getPlatformDisplayName(platform)}...`, 'info');
    
    // Create JS directory in dist
    const jsDistDir = path.join(this.config.distDir, 'js');
    this.ensureDir(jsDistDir);
    
    // Concatenate all JavaScript files with platform-specific environment
    const concatenatedJS = await this.concatenateFiles(platform);
    fs.writeFileSync(path.join(jsDistDir, 'game.js'), concatenatedJS);
    
    // Copy other files to base dist
    this.copyAssets();
    this.copyCSS();
    this.copyLibFiles(platform);
    this.copyStaticFiles();
    this.processIndexHTML(platform);
  }

  async build(args) {
    this.parseFlags(args);
    
    this.setInfo();
    
    this.log('Starting build process...', 'info');
    this.log(`Platform: ${this.config.flags.platform}`, 'info');
    this.log(`Minify: ${this.config.flags.minify}`, 'info');
    this.log(`Debug: ${this.config.flags.debug}`, 'info');
    this.log(`Packaging: ${this.config.flags.noPack ? 'disabled' : 'enabled'}\n`, 'info');
    
    // Clean and create dist directory
    if (fs.existsSync(this.config.distDir)) {
      this.log(`Cleaning ${this.config.distDir} folder`, 'info');
      fs.rmSync(this.config.distDir, { recursive: true });
    }
    this.ensureDir(this.config.distDir);
    
    try {
      // Platform-specific builds
      await this.buildForPlatform();
      
      this.log('\nBuild completed successfully!', 'success');
      this.log(`Output directory: ${this.config.distDir}`, 'info');
      
      // List generated files
      const files = fs.readdirSync(this.config.distDir);
      const outputFiles = files.filter(file => 
        file.endsWith('.zip') || file.endsWith('.apk')
      );
      if (outputFiles.length > 0) {
        this.log('Generated files:', 'info');
        outputFiles.forEach(file => {
          const filePath = path.join(this.config.distDir, file);
          const stats = fs.statSync(filePath);
          this.log(`  - ${file} (${(stats.size / 1024 / 1024).toFixed(2)} MB)`, 'info');
        });
      }
      
    } catch (error) {
      this.log('\nBuild failed:', 'error', error);
      process.exit(1);
    }
  }
  
  exit() {
    process.exit(0);
  }
}

async function build(args) {
  const builder = new BuildSystem();
  await builder.build(args);
}

// Run build if this script is executed directly
if (require.main === module) {
  build();
}

module.exports = {
  build,
  execSync,
  BuildSystem,
  buildProcess: process
};