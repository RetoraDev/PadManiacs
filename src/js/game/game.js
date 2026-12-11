let game, backgroundMusic, notifications, addonManager, achievementsManager, mouse;

/** @type {AccountData} User data with settings, characters, achievements, and progress */
let Account = {
  ...DEFAULT_ACCOUNT,
  ...JSON.parse(localStorage.getItem("Account") || "{}")
};

/** @type {File} Saves the original File class from being overwrited by Cordova */
const _File = window.File;

/** @type {boolean} Flag to trag if the game canvas parent is focused or not */
window.canvasFocused = true;

/**
 * Saves account data to localStorage
 */
const saveAccount = () => localStorage.setItem("Account", JSON.stringify(Account));

const WEBGL_FALLBACK_FLAG = 'pm_webgl_fallback_notice';

const isWebGLRequested = renderer => renderer === Phaser.WEBGL || renderer === 2;
const hasUsableWebGL = g => {
  try {
    if (!g || g.renderType !== Phaser.WEBGL) return false;
    const gl = g.renderer && g.renderer.gl;
    return !!(gl && (!gl.isContextLost || !gl.isContextLost()));
  } catch (e) {
    return false;
  }
};
const triggerWebGLFallback = reason => {
  if (sessionStorage.getItem('pm_webgl_fallback_done') === '1') return false;
  try {
    console.warn('[bootGame] WebGL unavailable, falling back to Canvas:', reason);
    Account.settings.renderer = Phaser.CANVAS;
    saveAccount();
    localStorage.setItem(WEBGL_FALLBACK_FLAG, '1');
    sessionStorage.setItem('pm_webgl_fallback_done', '1');
  } catch (e) {
    console.error('[bootGame] Failed to persist WebGL fallback', e);
  }
  window.location.reload();
  return true;
};

/**
 * Initializes and starts the Phaser game
 */
const bootGame = () => {
  if (game) {
    try { game.destroy(); } catch (e) {}
  }

  const requestedRenderer = Account.settings.renderer;
  const createGame = renderer => new Phaser.Game({
    width: 240,
    height: 140,
    renderer,
    scaleMode: Phaser.ScaleManager.SHOW_ALL,
    crisp: Account.settings.pixelated,
    antialias: false,
    alignV: false,
    alignH: true,
    enableDebug: false,
    failIfMajorPerformanceCaveat: false,
    forceSetTimeOut: false,
    clearBeforeRender: true,
    forceSingleUpdate: false,
    maxPointers: Account.settings.enableTouch || Account.settings.enableMouse ? 2 : 0,
    keyboard: true,
    mouse: true, //!!Account.settings.enableMouse,
    mouseWheel: !!Account.settings.enableMouse,
    mspointer: false,
    multiTexture: false,
    pointerLock: false,
    preserveDrawingBuffer: false,
    roundPixels: true,
    touch: Account.settings.enableTouch,
    transparent: false,
    parent: "canvas_parent",
    state: {
      create() {
        game.state.add('Boot', Boot);
        game.state.start('Boot');
        game.recorder = new ScreenRecorder(game);
      }
    },
    ...(window.GameConfig || {})
  });

  try {
    /** @type {Phaser.Game} Main Phaser game instance */
    game = createGame(requestedRenderer);
  } catch (error) {
    console.error('[bootGame] Failed to initialize game renderer', error);
    if (isWebGLRequested(requestedRenderer)) {
      triggerWebGLFallback('constructor-error');
      return;
    }
    throw error;
  }

  if (isWebGLRequested(requestedRenderer) && !hasUsableWebGL(game)) {
    triggerWebGLFallback('webgl-unavailable');
  }
};

window.onload = bootGame;

/**
 * Displays a running FPS counter in the top-right corner of the screen
 * @returns {Text} The FPS text object, updated every frame
 */
const addFpsText = () => {
  const text = new Text(238, 2, "");
  text.anchor.x = 1;
  game.time.events.loop(100, () => text.write(`${game.time.fps} (${game.renderer.renderSession.drawCount - 1})`));
  return text;
};

/**
 * Opens URL in default browser
 * @param {string} url - URL to open in the default browser
 */
window.openExternalUrl = url => {
  // Ensure URL is properly encoded
  const encodedUrl = encodeURI(url);

  switch (CURRENT_ENVIRONMENT) {
    case ENVIRONMENT.CORDOVA:
      navigator.app.loadUrl(encodedUrl, { openExternal: true });
      break;
    case ENVIRONMENT.NWJS:
      nw.Shell.openExternal(encodedUrl);
      break;
    case ENVIRONMENT.PYWEBVIEW: {
      const api = window.pywebview && window.pywebview.api;
      if (api && typeof api.open_external === 'function') {
        Promise.resolve(api.open_external(encodedUrl)).catch(console.error);
        break;
      }
      const a = document.createElement('a');
      a.href = encodedUrl;
      a.target = '_blank';
      a.click();
      break;
    }
    case ENVIRONMENT.NODE_FIREFOX: {
      const base = (typeof window !== 'undefined' && window.__PM_NODE_FIREFOX_API__)
        ? window.__PM_NODE_FIREFOX_API__
        : ((typeof location !== 'undefined' && location.origin ? location.origin : 'http://127.0.0.1:4173') + '/__pm__');
      fetch(base.replace(/\/$/, '') + '/open_external', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: encodedUrl })
      }).catch(console.error);
      break;
    }
    case ENVIRONMENT.WEB:
    default: {
      const a = document.createElement('a');
      a.href = encodedUrl;
      a.target = '_blank';
      a.click();
      break;
    }
  }
};

// TODO: Pending documentation
window.getSongKey = song => {
  if (!song) return null;
  
  if (song.chart) song = song.chart;
  
  // Create unique key for song (for both local and external)
  if (song.folderName) {
    return `local_${song.folderName}`;
  } else if (song.audioUrl) {
    // For external songs, use audio URL hash
    return `external_${this.hashString(song.audioUrl)}`;
  }
  return `unknown_${Date.now()}`;
}

// TODO: Pending documentation
window.getDifficultyColor = (value, returnIntFormat = false) => {
  const max = 11; // The actual maximum considered difficulty
  
  // Ensure the value is within the range [0, max]
  value = Math.max(0, Math.min(max, value));

  // Extract the RGB components of the start and end colors
  var startColor = { r: 25, g: 210, b: 25 };
  var endColor = { r: 210, g: 0, b: 0 };

  // Interpolate between the start and end colors
  var r = Math.floor(startColor.r + (endColor.r - startColor.r) * (value / max));
  var g = Math.floor(startColor.g + (endColor.g - startColor.g) * (value / max));
  var b = Math.floor(startColor.b + (endColor.b - startColor.b) * (value / max));

  // Combine the RGB components into a single tint value
  if (returnIntFormat) {
    return (r << 16) | (g << 8) | b;
  } else {
    // Combine the RGB components into a single tint value
    const hexR = Phaser.Color.componentToHex(r);
    const hexG = Phaser.Color.componentToHex(g);
    const hexB = Phaser.Color.componentToHex(b);
    
    return `#${hexR}${hexG}${hexB}`;
  }
};

// Audio pooling system
/** @type {Object} Audio pool for Phaser Audio objects */
const Audio = {
  pool: {},
  add: function (key) {
    if (!reset || !this.pool[key]) {
      this.pool[key] = game.add.audio(key);
    }
    return this.pool[key];
  },
  play: function (key, volume = 1, loop = false, reset = true) {
    // 
    const MAX_VOLUME = typeof Account.settings.sfxVolume != undefined ? Account.settings.sfxVolume / 100 : 1;
    volume = MAX_VOLUME * volume;
    
    if (game) {
      if (!reset || !this.pool[key]) {
        this.pool[key] = game.add.audio(key);
      }
      return this.pool[key].play(null, 0, volume, loop, reset);
    }
  },
  stop: function (key, fadeOut) {
    if (game) {
      const audio = this.pool[key];
      if (audio) {
        if (fadeOut) {
          audio.stop();
        } else {
          audio.fadeOut();
          audio.onFadeComplete.addOnce(() => audio.stop());
        }
      }
      return;
    }
  }
};

// TODO: Pending documentation
const createGradientBackground = (x, y, width, height, color) => {
  const bitmap = game.add.bitmapData(width, height);
    
  const gradient = bitmap.context.createLinearGradient(width, 0, 0, 0);
    
  const bgcolor = color || "rgba(44, 90, 198, 0.6)";
    
  gradient.addColorStop(0, 'transparent');
  gradient.addColorStop(0.3, bgcolor);
  gradient.addColorStop(0.7, bgcolor);
  gradient.addColorStop(1, 'transparent');
    
  bitmap.context.fillStyle = gradient;
  bitmap.context.fillRect(0, 0, width, height);
    
  const sprite = game.add.sprite(x, y, bitmap);
  return sprite;
};

// Register recovery listener
// TODO: Implement recovery from JavaScript freeze correctly
(() => {
  const script = document.createElement("script");
  script.text = `
    window.onerror = (details, file, line) => {
      localStorage.setItem('gameLastCrashed', 'true');
      if (!window.DEBUG && typeof window.eruda !== "undefined") eruda.init(); 
      const filename = file ? file.split('/').pop() : 'unknown file';
      const message = details + " On Line " + line + " of " + filename;
      console.error(message);
      game.state.add('ErrorScreen', ErrorScreen);
      game.state.start('ErrorScreen', false, false, message, 'Boot');
    };
  `;
  document.head.appendChild(script);
})();

// Multiplayer settings
/** @type {Object} Default multiplayer player settings derived from account settings */
const DEFAULT_PLAYER_SETTINGS = {
  autoplay: Account.settings.autoplay,
  scrollDirection: Account.settings.scrollDirection,
  noteColorOption: Account.settings.noteColorOption,
  noteSpeedMult: Account.settings.noteSpeedMult,
  speedMod: Account.settings.speedMod
};

/** @type {Object} Shared multiplayer match state */
window.multiplayerState = {
  song: null,
  difficultyIndex: 0,
  player1: {
    settings: { ...DEFAULT_PLAYER_SETTINGS },
    ready: false
  },
  player2: {
    settings: { ...DEFAULT_PLAYER_SETTINGS },
    joined: false,
    ready: false
  },
  counter: {
    player1: 0,
    player2: 0,
    draw: 0
  }
};

// New method to keep consistent rhythm pad size on mobile devices with different screen sizes 
const __updateRhythmPadSize = () => {
  if (!document.body || !document.body.style) return;
  
  const isLandscape = window.innerWidth > window.innerHeight;
  
  const reference = isLandscape ? window.innerHeight : window.innerWidth;
  
  const buttonWidth = Math.min(reference * 0.2, 240);
  const buttonHeight = buttonWidth * 0.888888;
  
  document.body.style.setProperty("--rhythm-pad-btn-width", `${buttonWidth}px`);
  document.body.style.setProperty("--rhythm-pad-btn-height", `${buttonHeight}px`);
  
  if (isLandscape) {
    document.body.style.setProperty("--rhythm-pad-visibility-landscape", Account.settings.showRhythmPadInLandscape ? "visible" : "hidden");
  }
};
              
__updateRhythmPadSize();
              
window.addEventListener("resize", () => __updateRhythmPadSize());

class XhrFetchResponse {
  constructor(url) {
    this.xhr = new XMLHttpRequest();
    this.status = 200;
    this.ok = true;
    this.url = url;
    
    // Placeholders
    this.type = "basic";
    this.body = new ReadableStream();
    this.bodyUsed = false;
    this.headers = new Headers();
    this.redirected = "false";
    this.statusText = "OK";
    
    this.send = (responseType) => {
      return new Promise((resolve, reject) => {
        const self = this;
        this.xhr.open('GET', this.url, true);
        this.xhr.responseType = responseType;
        console.log('resolving', url, 'as', responseType);
        this.xhr.onload = function() {
          self.status = this.status;
          if (this.status === 200) {
            self.ok = true;
            console.log('resolved');
            resolve(self.xhr.response);
          } else {
            self.ok = false;
            console.log('failed');
            reject(self.status);
          }
        };
        this.xhr.onerror = () => {
          self.status = this.status;
          status.ok = false;
          console.log('failed with', self.status);
          reject(self.status);
        };
        this.xhr.send();
      });
    };
    
    const responseTypes = ["text", "json", "blob", "arrayBuffer", "textStream"];
    
    for (const type of responseTypes) {
      this[type] = () => {
        return this.send(type.toLowerCase());
      };
    }
  }
}

const fetch = url => new Promise((resolve, reject) => {
  resolve(new XhrFetchResponse(url));
});