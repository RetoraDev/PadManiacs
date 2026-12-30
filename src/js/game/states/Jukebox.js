/**
 * @class Jukebox
 * @category Game States
 * @summary Music player mode with visualizers
 * @constructor
 * @param {Array} [songs] - Song list to play; defaults to local plus external songs.
 * @param {number} [startIndex] - Index of the first song to load.
 * @features
 * Playback controls, seek, skip and volume adjustment
 * Multiple audio visualizer modes
 * Fullscreen mode and per-song lyrics
 * @description
 * The Jukebox state is a full music player that cycles through the game's song
 * library with play, pause, seek, skip, shuffle and volume controls. It renders
 * animated audio visualizers, synchronized lyrics, and per-song background art,
 * and remembers the playback position of each song. Input is handled through
 * the gamepad, mouse and keyboard.
 * @example
 * // Modding usage example
 * // Start playback of every local and external song
 * game.state.start("Jukebox");
 *
 * // Or pass a custom song list and starting index
 * game.state.start("Jukebox", true, false, [songA, songB], 1);
 */
class Jukebox {
  /**
   * Initializes the song list, playback state, and visualizer settings.
   * @param {Array} [songs] - Song list to play when the state starts.
   * @param {number} [startIndex] - Index of the first song to load.
   */
  init(songs = null, startIndex = 0) {
    /** @type {Array} Song list managed by the jukebox. */
    this.songs = songs || (window.localSongs && window.externalSongs ? [...window.localSongs, ...window.externalSongs] : window.localSongs) || [];
    /** @type {number} Index of the currently loaded song. */
    this.currentIndex = startIndex || 0;
    /** @type {Object} The song object currently loaded. */
    this.currentSong = this.songs[this.currentIndex];
    /** @type {boolean} Whether audio is currently playing. */
    this.isPlaying = false;
    /** @type {boolean} Whether shuffle mode is active. */
    this.isShuffled = false;
    /** @type {boolean} Whether the main jukebox menu is visible. */
    this.menuVisible = false;
    /** @type {boolean} Whether the song list menu is visible. */
    this.songListMenuVisible = false;
    /** @type {Array} Original song order used to restore after shuffling. */
    this.originalSongOrder = [...this.songs];
    /** @type {string} Active visualizer type ('bars', 'symmetrical', etc.). */
    this.visualizerMode = 'symmetrical';
    /** @type {number} Seek step size in seconds per action. */
    this.seekSpeed = 1; // seconds per key press
    /** @type {number} Timestamp of the last seek action. */
    this.lastSeekTime = 0;
    /** @type {number} Minimum milliseconds between seek actions. */
    this.seekCooldown = 60; // ms between seek actions
    /** @type {number} Maximum milliseconds between presses for a double press. */
    this.doublePressTimeout = 200; // ms between presses to be considered a double press
    
    // Background system
    /** @type {Object|null} The currently active background descriptor. */
    this.currentBackground = null;
    /** @type {string|null} Key identifying the active background descriptor. */
    this.currentBackgroundKey = null;
    /** @type {Object} Cache of background preview media elements by filename. */
    this.backgroundElements = {};
    /** @type {CanvasBackground|null} Canvas background renderer. */
    this.backgroundSprite = null;
    /** @type {HTMLVideoElement|null} Video element used for video backgrounds. */
    this.videoElement = null;
    /** @type {number} Timestamp of the last video frame update. */
    this.lastVideoUpdate = 0;
    
    // Volume tunning
    /** @type {number} Minimum milliseconds between volume changes. */
    this.volumeCooldown = 100;
    /** @type {number} Timestamp of the last volume update. Used to calculate time before hinding the volume label. */
    this.lastVolumeUpdate = 0;
    /** @type {number} Timestamp of the last shuffe update. Used to calculate time before hinding the shuffe label. */
    this.lastShuffleUpdate = 0;
    
    // Visualizer
    /** @type {FullScreenAudioVisualizer|null} Active audio visualizer instance. */
    this.visualizer = null;
    
    // LRC system
    /** @type {Lyrics|null} Synchronized lyrics controller for the current song. */
    this.lyrics = null;
    /** @type {boolean} Whether the current song has lyrics. */
    this.hasLyrics = false;
    
    // Fullscreen mode
    /** @type {boolean} Whether the jukebox is in fullscreen mode. */
    this.fullscreenMode = false;
    
    // Button states and timers
    /** @type {Object<string, number>} Timestamps until each button stays highlighted. */
    this.buttonActiveTimers = {};
    /** @type {boolean} Whether the left seek button is held down. */
    this.mouseSeekLeftHeld = false;
    /** @type {boolean} Whether the right seek button is held down. */
    this.mouseSeekRightHeld = false;
    /** @type {boolean} Whether the user is dragging on the progress bar. */
    this.isMouseSeeking = false;
    
    // Remember playback position
    /** @type {Object} Remembered playback positions keyed by song. */
    this.playbackPositions = {};
  }

  /**
   * Sets up background, audio player, UI, visualizer, lyrics, and first song.
   */
  create() {
    game.camera.fadeIn(0x000000);
    
    // Setup background
    this.setupBackground();
    
    // Setup audio player
    this.setupAudioPlayer();
    
    // Setup UI
    this.setupUI();
    
    // Setup wheel seek
    this.setupWheelSeek();
    
    // Setup visualizer
    this.setupVisualizer();
    
    // Setup lyrics
    this.setupLyrics();
    
    // Add navigation hint
    /** @type {NavigationHint} On-screen hint bar with contextual button labels. */
    this.navigationHint = new NavigationHint('jukebox');
    
    // Load first song
    this.loadSong(this.currentIndex);
    
    // Execute addon behaviors
    addonManager.executeStateBehaviors(this.constructor.name, this);
  }

  /**
   * Creates the background canvas and resets background video state.
   */
  setupBackground() {
    /** @type {CanvasBackground} Canvas background renderer. */
    this.backgroundSprite = new CanvasBackground(0, 0);
    this.backgroundSprite.alpha = 0.4;
    /** @type {Object} Cache of background preview media elements by filename. */
    this.backgroundElements = {};
    /** @type {HTMLVideoElement|null} Muted looping video used for video backgrounds. */
    this.videoElement = null;
  }

  /**
   * Stops menu background music and creates the main audio element with its event handlers.
   */
  setupAudioPlayer() {
    if (backgroundMusic) {
      backgroundMusic.stop();
    }
    
    /** @type {HTMLAudioElement} Audio element driving all playback. */
    this.audioElement = document.createElement("audio");
    this.audioElement.volume = Account.settings.volume / 100;
    
    this.audioElement.addEventListener('timeupdate', () => {
      this.updateProgressBar();
      this.updateTimeDisplay();
    });
    
    this.audioElement.addEventListener('ended', () => {
      this.nextSong(true);
    });
    
    this.audioElement.addEventListener('error', (e) => {
      console.warn("Audio error:", e);
    });
  }

  /**
   * Builds the jukebox HUD: window manager, banner, metadata, progress bar and labels.
   */
  setupUI() {
    // Window manager
    /** @type {WindowManager} Manages popup windows and their focus. */
    this.windowManager = new WindowManager();
    
    // Background for readability
    /** @type {Phaser.Graphics} Dark strip behind the playback controls. */
    this.uiBackground = game.add.graphics(0, 0);
    this.uiBackground.beginFill(0x000000, 0.7);
    this.uiBackground.drawRect(0, 100, game.width, 40);
    this.uiBackground.endFill();
    
    // Song banner
    /** @type {CanvasBackground} Canvas rendering the current song banner. */
    this.bannerSprite = new CanvasBackground(4, 4);
    
    // Song metadata
    /** @type {Text} Song title label. */
    this.songTitle = new Text(102, 4, "", FONTS.shaded);
    /** @type {Text} Song artist label. */
    this.songArtist = new Text(104, 14, "", FONTS.default);
    /** @type {Text} Chart author credit label. */
    this.songCredit = new Text(104, 24, "", FONTS.default);
    
    // Playback time displays
    /** @type {Text} Elapsed playback time label. */
    this.currentTimeText = new Text(4, 104, "0:00", FONTS.default);
    /** @type {Text} Total duration label. */
    this.durationText = new Text(240 - 4, 104, "0:00", FONTS.default);
    this.durationText.anchor.x = 1;
    
    // Progress bar
    /** @type {Phaser.Graphics} Background track of the progress bar. */
    this.progressBarBg = game.add.graphics(24, 106);
    this.progressBarBg.lineStyle(2, 0x666666, 1);
    this.progressBarBg.moveTo(0, 0);
    this.progressBarBg.lineTo(188, 0);
    
    /** @type {Phaser.Graphics} Filled portion of the progress bar. */
    this.progressBar = game.add.graphics(24, 106);
    
    // Mouse interactivity for progress bar
    /** @type {Phaser.Sprite} Invisible hit area for progress bar mouse seeking. */
    this.progressBarInteractive = game.add.sprite(24, 104);
    this.progressBarInteractive.width = 188;
    this.progressBarInteractive.height = 6;
    this.progressBarInteractive.inputEnabled = true;
    this.progressBarInteractive.useHandCursor = true;
    
    // Mouse seek with progress bar
    this.progressBarInteractive.events.onInputDown.add(() => {
      this.seekToMousePosition();
      this.isMouseSeeking = true;
    });
    this.progressBarInteractive.events.onInputUp.add(() => {
      this.isMouseSeeking = false;
    });
    
    // Create playback controls
    this.createPlaybackControls();
    
    // Create lyrics display
    /** @type {Text} Current lyric line display. */
    this.lyricsText = new Text(game.width / 2, 64, "", FONTS.default_stroke);
    this.lyricsText.anchor.set(0.5);
    this.lyricsText.visible = true; // Always visible
    
    // Shuffle Label
    /** @type {Text} Temporary label showing shuffle state. */
    this.shuffleLabel = new Text(5, 90, "", FONTS.default_bg);
    this.shuffleLabel.visible = false;
    
    // Volume Label
    /** @type {Text} Temporary label showing volume state. */
    this.volumeLabel = new Text(game.width - 5, 90, "", FONTS.default_bg);
    this.volumeLabel.visible = false;
    this.volumeLabel.anchor.x = 1;
  }
  
  /**
   * Registers mouse wheel seeking when the mouse input manager is available.
   */
  setupWheelSeek() {
    if (mouse) {
      mouse.onWheel.add((direction) => {
        if (this.menuVisible || this.songListMenuVisible) return;
        
        if (direction === 'up') {
          this.seekForward();
        } else if (direction === 'down') {
          this.seekBackward();
        }
        
        this.flashProgressBar();
      });
    }
  }

  /**
   * Creates the clickable playback control sprites and wires their mouse handlers.
   */
  createPlaybackControls() {
    const centerX = game.width / 2;
    const yPos = 90;
    const buttonSpacing = 2; // 2px separation between buttons
    
    const buttonWidths = {
      visualization: 9,
      skip: 9,
      seek: 9,
      pause: 16,
      menu: 9
    };
    
    // Calculate total width including buttons and spacing
    const totalWidth = 
        buttonWidths.visualization + buttonSpacing +
        buttonWidths.skip + buttonSpacing +
        buttonWidths.seek + buttonSpacing +
        buttonWidths.pause + buttonSpacing +
        buttonWidths.seek + buttonSpacing +
        buttonWidths.skip + buttonSpacing +
        buttonWidths.menu;
    
    const startX = centerX - (totalWidth / 2);
    let currentX = startX;
    
    // Visualization button (leftmost)
    /** @type {Phaser.Sprite} Button cycling the visualizer mode. */
    this.visualizationButton = game.add.sprite(currentX + buttonWidths.visualization/2, yPos, "ui_jukebox_visualization", 0);
    this.visualizationButton.anchor.set(0.5);
    currentX += buttonWidths.visualization + buttonSpacing;
    
    // Left skip button
    /** @type {Phaser.Sprite} Button returning to the previous song. */
    this.skipLeftButton = game.add.sprite(currentX + buttonWidths.skip/2, yPos, "ui_jukebox_skip", 0);
    this.skipLeftButton.anchor.set(0.5);
    this.skipLeftButton.scale.x = -1; // Flip horizontally for left arrow
    currentX += buttonWidths.skip + buttonSpacing;
    
    // Left seek button
    /** @type {Phaser.Sprite} Button seeking backward through the song. */
    this.seekLeftButton = game.add.sprite(currentX + buttonWidths.seek/2, yPos, "ui_jukebox_seek", 0);
    this.seekLeftButton.anchor.set(0.5);
    this.seekLeftButton.scale.x = -1; // Flip horizontally for left arrow
    currentX += buttonWidths.seek + buttonSpacing;
    
    // Pause/Play toggle button (center) - larger button
    /** @type {Phaser.Sprite} Button toggling playback pause state. */
    this.pauseButton = game.add.sprite(currentX + buttonWidths.pause/2, yPos, "ui_jukebox_pause_toggle", 0);
    this.pauseButton.anchor.set(0.5);
    currentX += buttonWidths.pause + buttonSpacing;
    
    // Right seek button
    /** @type {Phaser.Sprite} Button seeking forward through the song. */
    this.seekRightButton = game.add.sprite(currentX + buttonWidths.seek/2, yPos, "ui_jukebox_seek", 0);
    this.seekRightButton.anchor.set(0.5);
    currentX += buttonWidths.seek + buttonSpacing;
    
    // Right skip button
    /** @type {Phaser.Sprite} Button advancing to the next song. */
    this.skipRightButton = game.add.sprite(currentX + buttonWidths.skip/2, yPos, "ui_jukebox_skip", 0);
    this.skipRightButton.anchor.set(0.5);
    currentX += buttonWidths.skip + buttonSpacing;
    
    // Menu button (rightmost)
    /** @type {Phaser.Sprite} Button opening the jukebox menu. */
    this.menuButton = game.add.sprite(currentX + buttonWidths.menu/2, yPos, "ui_jukebox_menu", 0);
    this.menuButton.anchor.set(0.5);
    
    // Setup mouse listeners
    this.visualizationButton.inputEnabled = true;
    this.visualizationButton.useHandCursor = true;
    this.visualizationButton.events.onInputDown.add(() => {
      this.changeVisualizerMode();
      this.setButtonActive('visualization', 100);
    });
    
    this.skipLeftButton.inputEnabled = true;
    this.skipLeftButton.useHandCursor = true;
    this.skipLeftButton.events.onInputDown.add(() => {
      this.previousSong();
      this.setButtonActive('skipLeft', 100);
    });
    
    this.seekLeftButton.inputEnabled = true;
    this.seekLeftButton.useHandCursor = true;
    this.seekLeftButton.events.onInputDown.add(() => this.mouseSeekLeftHeld = true);
    this.seekLeftButton.events.onInputUp.add(() => this.mouseSeekLeftHeld = false);
    
    this.pauseButton.inputEnabled = true;
    this.pauseButton.useHandCursor = true;
    this.pauseButton.events.onInputDown.add(() => {
      this.togglePlayback();
      this.setButtonActive('pause', 100);
    });
    
    this.seekRightButton.inputEnabled = true;
    this.seekRightButton.useHandCursor = true;
    this.seekRightButton.events.onInputDown.add(() => this.mouseSeekRightHeld = true);
    this.seekRightButton.events.onInputUp.add(() => this.mouseSeekRightHeld = false);
    
    this.skipRightButton.inputEnabled = true;
    this.skipRightButton.useHandCursor = true;
    this.skipRightButton.events.onInputDown.add(() => {
      this.nextSong();
      this.setButtonActive('skipRight', 100);
    });
    
    this.menuButton.inputEnabled = true;
    this.menuButton.useHandCursor = true;
    this.menuButton.events.onInputDown.add(() => {
      this.showMenu();
      this.setButtonActive('menu');
    });
  }

  /**
   * Creates the fullscreen audio visualizer bound to the audio element.
   */
  setupVisualizer() {
    /** @type {FullScreenAudioVisualizer} Fullscreen visualizer for the audio element. */
    this.visualizer = new FullScreenAudioVisualizer(this.audioElement, {
      visualizationType: this.visualizerMode,
      barColor: 0x76fcde,
      barWidth: 3,
      barSpacing: 1,
      barBaseHeight: 5,
      barMaxHeight: 40,
      alpha: 0.6,
      fftSize: 512,
      smoothing: 0.7
    });
  }

  /**
   * Loads or clears the synchronized lyrics for the current song.
   */
  setupLyrics() {
    // Check if current song has lyrics
    if (this.currentSong.lyrics) {
      this.loadLyrics(this.currentSong.lyricsContent);
    } else {
      this.lyrics = null;
      this.hasLyrics = false;
    }
  }

  /**
   * Parses an LRC string into a synchronized lyrics object.
   * @param {string} lrcContent - LRC lyric content for the current song.
   */
  loadLyrics(lrcContent) {
    if (lrcContent && lrcContent != "") {
      this.lyrics = new Lyrics({
        textElement: this.lyricsText,
        maxLineLength: 25,
        lrc: lrcContent
      });
      
      this.hasLyrics = true;
    } else {
      this.lyrics = null;
      this.hasLyrics = false;
    }
  }

  /**
   * Builds a stable key identifying a song for saved playback positions.
   * @param {Object} song - Song object to identify.
   * @returns {string} Unique key for the song.
   */
  getSongKey(song) {
    // Create unique key for song
    if (song.folderName) {
      return `local_${song.folderName}`;
    } else if (song.audioUrl) {
      let hash = 0;
      for (let i = 0; i < song.audioUrl.length; i++) {
        const char = song.audioUrl.charCodeAt(i);
        hash = ((hash << 5) - hash) + char;
        hash = hash & hash;
      }
      return `external_${hash.toString(36)}`;
    }
    return `unknown_${Date.now()}`;
  }

  /**
   * Clears the remembered playback position for the current song.
   */
  resetPlaybackPosition() {
    if (this.audioElement && this.currentSong) {
      const songKey = this.getSongKey(this.currentSong);
      this.playbackPositions[songKey] = 0;
    }
  }
  
  /**
   * Saves the current audio playback position for the current song.
   */
  savePlaybackPosition() {
    if (this.audioElement && this.currentSong) {
      const songKey = this.getSongKey(this.currentSong);
      this.playbackPositions[songKey] = this.audioElement.currentTime;
    }
  }

  /**
   * Gets the remembered playback position for the current song, or zero.
   * @returns {number} Saved time in seconds.
   */
  loadPlaybackPosition() {
    if (this.currentSong) {
      const songKey = this.getSongKey(this.currentSong);
      const savedPosition = this.playbackPositions[songKey];
      if (savedPosition && savedPosition > 0) {
        return savedPosition;
      }
    }
    return 0;
  }

  /**
   * Loads the song at the given index and begins playback.
   * @param {number} index - Song index in the playlist.
   * @param {boolean} [reset] - When true, restart from position zero.
   */
  loadSong(index, reset) {
    if (index < 0 || index >= this.songs.length) return;
    
    // Save or reset current playback position before switching
    if (reset) {
      this.resetPlaybackPosition();
    } else {
      this.savePlaybackPosition();
    }
    
    // Stop current playback
    this.audioElement.pause();
    this.isPlaying = false;
    
    // Update current index and song
    this.currentIndex = index;
    this.currentSong = this.songs[this.currentIndex];
    
    // Load audio
    this.audioElement.src = this.currentSong.audioUrl;
    
    // Update UI
    this.updateSongDisplay();
    this.updateBackground();
    
    // Load lyrics for new song
    this.setupLyrics();
    
    // Start playback from saved position or beginning
    const startTime = this.loadPlaybackPosition();
    this.audioElement.currentTime = startTime;
    
    this.play();
  }

  /**
   * Refreshes the song title, artist, credit and banner display from the current song.
   */
  updateSongDisplay() {
    const song = this.currentSong;
    
    this.songTitle.write(song.titleTranslit || song.title || __("Unknown Title||Título Desconocido"), 33);
    this.songArtist.write(song.artistTranslit || song.artist || __("Unknown Artist||Artista Desconocido"), 33);
    this.songCredit.write(song.credit || "", 33);
    
    this.bannerSprite.ctx.clearRect(0, 0, 96, 32);
    this.bannerSprite.dirty();
    
    if (song.bannerUrl) {
      const bannerImg = new Image();
      bannerImg.onload = () => {
        this.bannerSprite.ctx.drawImage(bannerImg, 0, 0, 96, 32);
        this.bannerSprite.dirty();
      };
      bannerImg.src = song.bannerUrl;
    }
  }

  /**
   * Checks whether a filename has a supported video extension.
   * @param {string} name - File name or URL.
   * @returns {boolean} True when the name looks like a video.
   */
  isVideoFilename(name) {
    return /\.(mp4|webm|ogv|ogg|mov|m4v|avi|mkv)$/i.test(String(name || ""));
  }

  /**
   * Converts a beat position to chart time in seconds.
   * @param {number} beat - Beat position.
   * @returns {number} Time in seconds.
   */
  beatToSec(beat) {
    const chart = this.currentSong || {};
    return SMFile.beatToSec(chart.bpmChanges || [], chart.stops || [], beat);
  }

  /**
   * Returns the current chart time based on the audio element.
   * @returns {number} Current chart time in seconds.
   */
  getBackgroundChartTime() {
    const chart = this.currentSong || {};
    const chartOffset = chart.offset || 0;
    const userOffset = (Account.settings.userOffset || 0) / 1000;
    return Math.max(0, (this.audioElement?.currentTime || 0) + chartOffset - userOffset);
  }

  /**
   * Stops the active video and clears the background canvas.
   */
  clearBackgroundPreview() {
    if (this.videoElement) {
      try { this.videoElement.pause(); } catch (e) {}
    }
    this.videoElement = null;
    if (this.backgroundSprite) {
      this.backgroundSprite.ctx.clearRect(0, 0, game.width, game.height);
      this.backgroundSprite.dirty();
    }
  }

  /**
   * Draws an image or video element onto the background canvas.
   * @param {HTMLImageElement|HTMLVideoElement} element - Media element to draw.
   */
  drawBackgroundElement(element) {
    if (!element || element.__errored) {
      this.clearBackgroundPreview();
      return;
    }
    try {
      this.backgroundSprite.ctx.clearRect(0, 0, game.width, game.height);
      this.backgroundSprite.ctx.drawImage(element, 0, 0, game.width, game.height);
      this.backgroundSprite.dirty();
    } catch (e) {
      element.__errored = true;
      this.clearBackgroundPreview();
    }
  }

  /**
   * Loads or reuses an image background and draws it when still active.
   * @param {string} filename - Background filename key.
   * @param {string} url - Image URL.
   * @param {string} key - Descriptor key that requested this image.
   */
  loadBackgroundImage(filename, url, key) {
    if (!url || filename === "undefined") {
      this.clearBackgroundPreview();
      return;
    }
    const cached = this.backgroundElements[filename];
    if (cached && cached.__type === "image" && !cached.__errored) {
      this.drawBackgroundElement(cached);
      return;
    }
    const img = new Image();
    img.__type = "image";
    img.__url = url;
    img.__errored = false;
    img.onload = () => {
      if (this.currentBackgroundKey !== key) return;
      this.backgroundElements[filename] = img;
      this.drawBackgroundElement(img);
    };
    img.onerror = () => {
      img.__errored = true;
      if (this.currentBackgroundKey !== key) return;
      this.backgroundElements[filename] = img;
      this.clearBackgroundPreview();
    };
    img.src = url;
  }

  /**
   * Loads or reuses a muted, looping video background and draws it when active.
   * @param {string} filename - Background filename key.
   * @param {string} url - Video URL.
   * @param {string} key - Descriptor key that requested this video.
   */
  loadBackgroundVideo(filename, url, key) {
    if (!url || filename === "undefined") {
      this.clearBackgroundPreview();
      return;
    }
    const cached = this.backgroundElements[filename];
    if (cached && cached.__type === "video" && !cached.__errored) {
      this.videoElement = cached;
      cached.muted = true;
      cached.volume = 0;
      cached.loop = true;
      if (cached.readyState >= 2) this.drawBackgroundElement(cached);
      return;
    }
    const video = document.createElement("video");
    video.__type = "video";
    video.__url = url;
    video.__errored = false;
    video.muted = true;
    video.volume = 0;
    video.loop = true;
    video.autoplay = false;
    video.preload = "auto";
    video.addEventListener("canplaythrough", () => {
      if (this.currentBackgroundKey !== key) return;
      this.backgroundElements[filename] = video;
      if (this.videoElement && this.videoElement !== video) {
        try { this.videoElement.pause(); } catch (e) {}
      }
      this.videoElement = video;
      if (video.readyState >= 2) this.drawBackgroundElement(video);
    }, { once: true });
    video.onerror = () => {
      video.__errored = true;
      if (this.currentBackgroundKey !== key) return;
      this.backgroundElements[filename] = video;
      this.clearBackgroundPreview();
    };
    video.src = url;
  }

  /**
   * Applies a background descriptor to the canvas and starts loading its media.
   * @param {Object} bg - Background descriptor with file, type, beat and optional url.
   */
  applyBackground(bg) {
    const chart = this.currentSong || {};
    const file = bg && bg.file;
    this.currentBackground = bg;

    if (this.videoElement) {
      try { this.videoElement.pause(); } catch (e) {}
      this.videoElement = null;
    }
    this.backgroundSprite.ctx.clearRect(0, 0, game.width, game.height);
    this.backgroundSprite.dirty();

    if (!file || file === "-nosongbg-") return;

    const isVideo = bg.type === "video" || this.isVideoFilename(file);
    const url = bg.url || (file === chart.background ? chart.backgroundUrl : null);
    if (isVideo) this.loadBackgroundVideo(file, url, this.currentBackgroundKey);
    else this.loadBackgroundImage(file, url, this.currentBackgroundKey);
  }

  /**
   * Synchronizes a background video's playback position with the audio element.
   * @param {HTMLVideoElement} video - Video element to synchronize.
   * @param {Object} bg - Active background descriptor.
   * @param {number} now - Current chart time in seconds.
   */
  syncBackgroundVideo(video, bg, now) {
    if (!video || video.__errored) return;
    video.muted = true;
    video.volume = 0;
    video.loop = true;

    const activeBeat = (bg.beat != null && isFinite(bg.beat)) ? bg.beat : 0;
    const startSec = this.beatToSec(activeBeat);
    let target = Math.max(0, (now || 0) - startSec);

    if (this.isPlaying) {
      if (video.paused) {
        try {
          const p = video.play();
          if (p && p.catch) p.catch(() => {});
        } catch (e) {}
      }
      if (isFinite(video.duration) && video.duration > 0) {
        target = target % video.duration;
        if (Math.abs((video.currentTime || 0) - target) > 0.2) {
          try { video.currentTime = target; } catch (e) {}
        }
      }
      if (game.time.now - (this.lastVideoUpdate || 0) >= 66) {
        this.lastVideoUpdate = game.time.now;
        if (video.readyState >= 2) this.drawBackgroundElement(video);
      }
    } else {
      if (!video.paused) {
        try { video.pause(); } catch (e) {}
      }
      if (isFinite(video.duration) && video.duration > 0) target = target % video.duration;
      const cur = video.currentTime || 0;
      if (Math.abs(cur - target) > 0.05) {
        try { video.currentTime = target; } catch (e) {}
        const drawWhenReady = () => {
          if (this.videoElement === video && video.readyState >= 2) this.drawBackgroundElement(video);
        };
        if (video.readyState >= 2) drawWhenReady();
        else video.addEventListener('seeked', drawWhenReady, { once: true });
      } else if (video.readyState >= 2) {
        this.drawBackgroundElement(video);
      }
    }
  }

  /**
   * Selects and draws the background active at the current song time.
   */
  updateBackgroundPreview() {
    const chart = this.currentSong;
    if (!chart || !this.backgroundSprite) return;

    const now = this.getBackgroundChartTime();
    let active = null;
    if (chart.background || chart.backgroundUrl) {
      const file = chart.background || chart.backgroundUrl;
      active = {
        file,
        url: chart.backgroundUrl,
        type: this.isVideoFilename(file) ? "video" : "image",
        beat: -Infinity
      };
    } else {
      active = { file: "-nosongbg-", type: "image", beat: -Infinity };
    }

    const backgrounds = Array.isArray(chart.backgrounds) ? chart.backgrounds : [];
    for (let i = 0; i < backgrounds.length; i++) {
      const bg = backgrounds[i];
      if (!bg) continue;
      if (now >= this.beatToSec(bg.beat) - 0.0001) active = bg;
    }

    const activeUrl = active.url || (active.file === chart.background ? chart.backgroundUrl : "") || "";
    const key = (active.beat != null ? active.beat : -1) + "|" + (active.file || "") + "|" + (active.type || "") + "|" + activeUrl;
    if (key !== this.currentBackgroundKey) {
      this.currentBackgroundKey = key;
      this.applyBackground(active);
    }

    const isVideo = active.type === "video" || this.isVideoFilename(active.file);
    if (isVideo && this.videoElement && !this.videoElement.__errored) {
      this.syncBackgroundVideo(this.videoElement, active, now);
    } else if (isVideo && this.videoElement && this.videoElement.__errored) {
      this.clearBackgroundPreview();
    } else if (!isVideo && this.videoElement) {
      try { this.videoElement.pause(); } catch (e) {}
      this.videoElement = null;
    }
  }

  /**
   * Resets background preview state for the current song and applies its background.
   */
  updateBackground() {
    this.currentBackground = null;
    this.currentBackgroundKey = null;
    this.disposeBackground();
    this.backgroundSprite.ctx.clearRect(0, 0, 240, 140);
    this.backgroundSprite.dirty();

    this.updateBackgroundPreview();
  }

  /**
   * Updates the total duration label from the audio element.
   */
  updateDurationDisplay() {
    const duration = this.audioElement.duration;
    this.durationText.write(TimeUtils.formatTime(duration));
  }

  /**
   * Redraws the progress bar fill based on the audio element's current time.
   */
  updateProgressBar() {
    const currentTime = this.audioElement.currentTime;
    const duration = this.audioElement.duration;
    
    if (!TimeUtils.isValidTime(duration)) return;
    
    const progress = currentTime / duration;
    const barWidth = 188 * progress;
    
    this.progressBar.clear();
    this.progressBar.lineStyle(2, this.isMouseSeeking ? 0xffffff : 0x76fcde, 1);
    this.progressBar.moveTo(0, 0);
    this.progressBar.lineTo(barWidth, 0);
  }

  /**
   * Updates the elapsed time label from the audio element.
   */
  updateTimeDisplay() {
    const currentTime = this.audioElement.currentTime;
    this.currentTimeText.write(TimeUtils.formatTime(currentTime));
  }

  /**
   * Shows or hides HUD elements according to the current fullscreen mode.
   */
  updateFullscreenMode() {
    if (this.fullscreenMode) {
      // Fullscreen mode: background alpha 1, hide UI elements except lyrics
      this.backgroundSprite.alpha = 1;
      this.uiBackground.visible = false;
      this.bannerSprite.visible = false;
      this.songTitle.visible = false;
      this.songArtist.visible = false;
      this.songCredit.visible = false;
      this.currentTimeText.visible = false;
      this.durationText.visible = false;
      this.progressBarBg.visible = false;
      this.progressBar.visible = false;
      this.visualizationButton.visible = false;
      this.skipLeftButton.visible = false;
      this.seekLeftButton.visible = false;
      this.pauseButton.visible = false;
      this.seekRightButton.visible = false;
      this.skipRightButton.visible = false;
      this.menuButton.visible = false;
      this.navigationHint.visible = false;
    } else {
      // Normal mode: restore all UI elements
      this.backgroundSprite.alpha = 0.4;
      this.uiBackground.visible = true;
      this.bannerSprite.visible = true;
      this.songTitle.visible = true;
      this.songArtist.visible = true;
      this.songCredit.visible = true;
      this.currentTimeText.visible = true;
      this.durationText.visible = true;
      this.progressBarBg.visible = true;
      this.progressBar.visible = true;
      this.visualizationButton.visible = true;
      this.skipLeftButton.visible = true;
      this.seekLeftButton.visible = true;
      this.pauseButton.visible = true;
      this.seekRightButton.visible = true;
      this.skipRightButton.visible = true;
      this.menuButton.visible = true;
      this.navigationHint.visible = true;
    }
    
    // Lyrics are always visible in both modes
    this.lyricsText.visible = true;
  }

  /**
   * Toggles fullscreen mode and refreshes the HUD visibility.
   */
  toggleFullscreen() {
    this.fullscreenMode = !this.fullscreenMode;
    this.updateFullscreenMode();
  }

  /**
   * Refreshes the playback control frames from active timers and input state.
   */
  updateButtonStates() {
    const currentTime = game.time.now;
    
    // Update menu button based on active timer
    this.menuButton.frame = this.buttonActiveTimers.menu > currentTime ? 1 : 0;
    
    if (this.menuVisible || this.songListMenuVisible) return;
    
    // Update pause button based on playback state
    const pauseFrame = this.isPlaying ? 0 : 1; // 0 = pause icon, 1 = play icon
    this.pauseButton.frame = this.buttonActiveTimers.pause > currentTime ? 2 : pauseFrame;
    
    // Update seek buttons based on held state
    this.seekLeftButton.frame = this.mouseSeekLeftHeld ? 1 : 0;
    this.seekRightButton.frame = this.mouseSeekRightHeld ? 1 : 0;
    
    // Update skip buttons based on active timers
    this.skipLeftButton.frame = this.buttonActiveTimers.skipLeft > currentTime ? 1 : 0;
    this.skipRightButton.frame = this.buttonActiveTimers.skipRight > currentTime ? 1 : 0;
    
    // Update visualization button based on active timer
    this.visualizationButton.frame = this.buttonActiveTimers.visualization > currentTime ? 1 : 0;
  }

  /**
   * Marks a playback button as active for a short highlight duration.
   * @param {string} buttonName - Key of the button timer to set.
   * @param {number} [duration=100] - Highlight duration in milliseconds.
   */
  setButtonActive(buttonName, duration = 100) {
    this.buttonActiveTimers[buttonName] = game.time.now + duration;
  }

  /**
   * Steps the master volume by a delta and persists the account setting.
   * @param {number} delta - Volume change in percentage points.
   */
  changeVolume(delta) {
    let currentVolume = Account.settings.volume;
    let newVolume = currentVolume + delta;
    
    newVolume = Phaser.Math.clamp(newVolume, 0, 100);
    
    Account.settings.volume = newVolume;
    saveAccount();
      
    this.audioElement.volume = newVolume / 100;
      
    if (newVolume !== currentVolume) {
      const volumeText = newVolume > 0 ? `${newVolume}%` : __("(MUTED|SILENCIADO)");
      this.volumeLabel.write(__(`(VOLUME|VOLUMEN):␣${volumeText}`));
    }
    
    this.volumeLabel.visible = true;
    this.lastVolumeUpdate = game.time.now;
  }

  /**
   * Starts playback of the audio element and flips the isPlaying flag.
   */
  play() {
    this.audioElement.play().then(() => {
      this.isPlaying = true;
      this.updateBackgroundPreview();
    }).catch(error => {
      console.warn("Playback failed:", error);
      this.isPlaying = false;
      // On error, try to start from beginning
      this.audioElement.currentTime = 0;
      this.play();
    });
  }

  /**
   * Pauses the audio element and clears the isPlaying flag.
   */
  pause() {
    this.audioElement.pause();
    this.isPlaying = false;
    if (this.videoElement) {
      try { this.videoElement.pause(); } catch (e) {}
    }
  }

  /**
   * Toggles between play and pause, flashing the pause button frame.
   */
  togglePlayback() {
    if (this.isPlaying) {
      this.pause();
    } else {
      this.play();
    }
    
    // Show active frame on pause button
    this.pauseButton.frame = 2; // Active frame
    this.setButtonActive('pause', 100);
  }

  /**
   * Advances to the next song, looping to the start of the playlist.
   * @param {boolean} [reset] - When true, discard the remembered position.
   */
  nextSong(reset) {
    let nextIndex = this.currentIndex + 1;
    if (nextIndex >= this.songs.length) {
      nextIndex = 0; // Loop to beginning
    }
    this.loadSong(nextIndex, reset);
  }

  /**
   * Moves to the previous song, looping to the end of the playlist.
   */
  previousSong() {
    let prevIndex = this.currentIndex - 1;
    if (prevIndex < 0) {
      prevIndex = this.songs.length - 1; // Loop to end
    }
    this.loadSong(prevIndex);
  }

  /**
   * Toggles shuffle mode, randomizing or restoring the song order.
   */
  toggleShuffle() {
    this.isShuffled = !this.isShuffled;
    
    if (this.isShuffled) {
      // Shuffle the playlist (Fisher-Yates algorithm)
      const shuffled = [...this.songs];
      for (let i = shuffled.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
      }
      this.songs = shuffled;
    } else {
      // Restore original order
      this.songs = [...this.originalSongOrder];
    }
    
    // Show active frame on visualization button for shuffle
    this.setButtonActive('visualization', 100);
    
    // Show shuffle state label
    this.shuffleLabel.visible = true;
    
    this.shuffleLabel.write(__(`(SHUFFLE|ALEATORIO):␣${this.isShuffled ? 'ON' : 'OFF'}`));
    this.lastShuffleUpdate = game.time.now;
  }

  /**
   * Seeks forward in the current song by one seek step.
   */
  seekForward() {
    const currentTime = this.audioElement.currentTime;
    const newTime = Math.min(currentTime + this.seekSpeed, this.audioElement.duration || Infinity);
    this.audioElement.currentTime = newTime;
  }

  /**
   * Seeks backward in the current song by one seek step.
   */
  seekBackward() {
    const currentTime = this.audioElement.currentTime;
    const newTime = Math.max(currentTime - this.seekSpeed, 0);
    this.audioElement.currentTime = newTime;
  }
  
  /**
   * Seeks the audio element to the position under the mouse pointer on the progress bar.
   */
  seekToMousePosition() {
    if (!this.audioElement || !this.audioElement.duration || !TimeUtils.isValidTime(this.audioElement.duration)) {
      return;
    }
    
    const pointer = game.input.activePointer;
    
    // Calculate click position relative to progress bar
    const barStartX = 24;
    const barEndX = 24 + 188;
    const mouseX = pointer.x;
    
    // Clamp to bar bounds
    const clampedX = Math.max(barStartX, Math.min(barEndX, mouseX));
    
    // Calculate progress percentage (0 to 1)
    const progress = (clampedX - barStartX) / 188;
    
    // Calculate new time
    const newTime = progress * this.audioElement.duration;
    
    // Seek to position
    const wasPlaying = this.isPlaying;
    this.audioElement.currentTime = newTime;
  }
  
  /**
   * Cycles to the next visualizer type and applies it to the display.
   */
  changeVisualizerMode() {
    const modes = ['bars', 'symmetrical', 'waveform', 'circular'];
    const currentIndex = modes.indexOf(this.visualizerMode);
    const nextIndex = (currentIndex + 1) % modes.length;
    this.visualizerMode = modes[nextIndex];
    
    this.visualizer.setVisualizationType(this.visualizerMode);
    
    // Show active frame on visualization button
    this.setButtonActive('visualization', 100);
  }

  /**
   * Opens the playlist window listing every song with its title.
   */
  showSongList() {
    this.songListMenuVisible = true;

    const menuBg = game.add.graphics(0, 0);
    menuBg.width = game.width;
    menuBg.height = game.width;
    menuBg.inputEnabled = true;
    
    menuBg.beginFill(0x000000, 0.5);
    menuBg.drawRect(0, 0, game.width, game.height);
    menuBg.endFill();
    
    const menu = this.windowManager.createWindow(3, 1, 24, 15, "6");
    
    // Add all songs to the menu
    this.songs.forEach((song, index) => {
      const title = song.titleTranslit || song.title || `Song ${index + 1}`;
      const isCurrent = index === this.currentIndex;
      
      menu.addItem(
        title,
        isCurrent ? "ui_jukebox_now_playing" : "",
        () => {
          if (index !== this.currentIndex) {
            this.loadSong(index);
          }
          menu.destroy();
          menuBg.destroy();
          game.time.events.add(0, () => this.songListMenuVisible = false);
        },
        false
      );
    });
    
    menu.onCancel.add(() => {
      menu.destroy();
      menuBg.destroy();
      game.time.events.add(0, () => this.songListMenuVisible = false);
    });
    
    // Set initial selection to current song
    menu.selectIndex(this.currentIndex);
    
    this.windowManager.focus(menu);
  }

  /**
   * Opens the jukebox menu with song list, shuffle, and exit options.
   */
  showMenu() {
    this.menuVisible = true;
    
    this.setButtonActive('menu', 100);
    
    const menuBg = game.add.graphics(0, 0);
    menuBg.width = game.width;
    menuBg.height = game.width;
    menuBg.inputEnabled = true;
    
    if (this.fullscreenMode) {
      menuBg.beginFill(0x000000, 0.5);
      menuBg.drawRect(0, 0, game.width, game.height);
      menuBg.endFill();
    }
    
    const menu = this.windowManager.createWindow(20.5, 6.5, 9, 6, "6");
    menu.fontTint = 0xffffff;
    
    menu.addItem(__("Song List||Playlist"), ">", () => {
      menu.destroy();
      menuBg.destroy();
      this.menuVisible = false;
      this.showSongList();
    });
    
    menu.addSettingItem(__("Shuffle||Aleatorio"), [__("ON||Sí"), __("OFF||No")], this.isShuffled ? 0 : 1, () => this.toggleShuffle());
    
    menu.addItem(__("Close Menu||Cerrar Menú"), "", () => {
      menu.destroy();
      menuBg.destroy();
      setTimeout(() => this.menuVisible = false);
    }, true);
    
    menu.addItem(__("Exit Jukebox||Salir al título"), "", () => {
      this.exitJukebox();
    });
    
    this.windowManager.focus(menu);
  }

  /**
   * Pauses and releases every background image/video element.
   */
  disposeBackground() {
    this.currentBackground = null;
    this.currentBackgroundKey = null;
    if (this.backgroundElements) {
      Object.keys(this.backgroundElements).forEach(filename => {
        const element = this.backgroundElements[filename];
        if (element && element.__type === "video") {
          try { element.pause(); } catch (e) {}
          element.src = "";
        }
      });
    }
    this.backgroundElements = {};
    if (this.videoElement) {
      try { this.videoElement.pause(); } catch (e) {}
      this.videoElement.src = "";
      this.videoElement = null;
    }
  }

  /**
   * Saves the playback position, cleans up audio/visualizer resources, and exits.
   */
  exitJukebox() {
    // Save current playback position before exiting
    this.savePlaybackPosition();
    
    // Clean up
    this.audioElement.pause();
    this.audioElement.src = "";
    this.disposeBackground();
    
    if (this.visualizer) {
      this.visualizer.destroy();
    }
    
    if (this.lyrics) {
      this.lyrics.destroy();
    }
    
    // Return to main menu
    game.state.start("MainMenu");
  }

  /**
   * Updates the visualizer, displays, video background, and input each frame.
   */
  update() {
    // Update visualizer
    if (this.visualizer) {
      this.visualizer.update();
    }
    
    this.updateLabelsDisplay();
    this.updateDurationDisplay();
    this.updateBackgroundPreview();
    this.updateButtonStates();
    this.updateLyrics();
    
    this.handleInput();
  }
  
  /**
   * Hides volume and shuffle labels when their time expire
   */
  updateLabelsDisplay() {
    // Hide shuffle label
    if (this.shuffleLabel.visible && game.time.now - this.lastShuffleUpdate > 1500) {
      this.shuffleLabel.visible = false;
    }
    
    // Hide volume label
    if (this.volumeLabel.visible && game.time.now - this.lastVolumeUpdate >= 1000) {
      this.volumeLabel.visible = false;
    }
  }

  /**
   * Advances the lyrics display to the current audio time.
   */
  updateLyrics() {
    if (this.hasLyrics && this.lyrics && this.audioElement) {
      const currentTime = this.audioElement.currentTime;
      this.lyrics.move(currentTime);
    } else {
      this.lyricsText.write(""); // Clear lyrics if none available
    }
  }

  /**
   * Processes gamepad and mouse input for playback, volume, seek and menus.
   */
  handleInput() {
    const currentTime = game.time.now;
    
    // Update gamepad and window manager
    gamepad.update();
    this.windowManager.update();
    
    // Don't trigger actions if menu is visible
    if (this.menuVisible || this.songListMenuVisible) return;
    
    // Play/Pause (A button)
    if (gamepad.pressed.a) {
      this.togglePlayback();
    }
    
    // Fullscreen toggle (B button)
    if (gamepad.pressed.b) {
      this.toggleFullscreen();
    }
    
    // Visualizer mode change (Select button)
    if (gamepad.pressed.select) {
      this.changeVisualizerMode();
    }
    
    // Menu (Start button)
    if (gamepad.pressed.start) {
      this.showMenu();
    }
    
    // Handle volume
    if (currentTime - this.lastVolumeUpdate > this.volumeCooldown) {
      // Volume control (UP/DOWN)
      if (gamepad.held.up) {
        this.changeVolume(1); // Increase volume
      }
      
      if (gamepad.held.down) {
        this.changeVolume(-1); // Decrease volume
      }
    }
    
    // Seek handling
    if (currentTime - this.lastSeekTime > this.seekCooldown) {
      // Single press - seek
      if (gamepad.held.left || this.mouseSeekLeftHeld) {
        this.seekBackward();
        this.lastSeekTime = currentTime;
      }
      
      if (gamepad.held.right || this.mouseSeekRightHeld) {
        this.seekForward();
        this.lastSeekTime = currentTime;
      }
    }
    
    // Mouse seek
    if (this.isMouseSeeking) {
      if (currentTime - this.lastSeekTime > this.seekCooldown) {
        this.seekToMousePosition();
      }
      
      this.updateProgressBar();
    }
    
    // Double press detection for song change
    if (gamepad.pressed.left && currentTime - this.lastLeftPress < this.doublePressTimeout) {
      this.previousSong();
      this.setButtonActive('skipLeft', 100);
      this.lastSeekTime = currentTime;
    }
    
    if (gamepad.pressed.right && currentTime - this.lastRightPress < this.doublePressTimeout) {
      this.nextSong();
      this.setButtonActive('skipRight', 100);
      this.lastSeekTime = currentTime;
    }
    
    // Track press times for double press detection
    if (gamepad.pressed.left) {
      this.lastLeftPress = currentTime;
    }
    
    if (gamepad.pressed.right) {
      this.lastRightPress = currentTime;
    }
  }

  /**
   * Saves position and cleans up audio, visualizer, and lyrics resources.
   */
  shutdown() {
    // Save current playback position before shutting down
    this.savePlaybackPosition();
    
    // Clean up resources
    this.audioElement.pause();
    this.audioElement.src = "";
    this.disposeBackground();
    
    if (this.visualizer) {
      this.visualizer.destroy();
    }
    
    if (this.lyrics) {
      this.lyrics.destroy();
    }
  }
}
