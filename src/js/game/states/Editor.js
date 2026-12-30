/**
 * @class Editor
 * @category Game States
 * @summary Chart editing mode
 * @constructor
 * @features
 * Full 4-panel chart editor with cursor and snap grid
 * Place, select, copy, mirror and delete notes
 * BPM, stop, and background change editing
 * Metadata editing, playtesting, and SM/zip import or export
 * @description
 * The Editor state is the in-game chart editor where players author and edit
 * songs, from metadata and media files to the notes themselves. It offers a
 * gamepad and mouse driven editing canvas with note placement, selection,
 * area selection, freezes, mines, BPM changes, stops and background changes.
 * Charts can be imported from StepMania packages or exported as zip files.
 */
class Editor {
  /**
   * Initializes the editor with a song and resets all editing state.
   * @param {Object} [song] - Song object to edit; a blank song is created when null.
   */
  init(song = null) {
    /** @type {Object} The song object currently being edited. */
    this.song = song || this.createNewSong();
    /** @type {boolean} True when starting from a pre-existing song. */
    this.initializedWithSong = song ? true : false;
    /** @type {string} Current editor screen ('metadata' or 'chartEdit'). */
    this.currentScreen = "metadata";
    /** @type {number} Index of the difficulty currently being edited. */
    this.currentDifficultyIndex = 0;
    /** @type {number} Snap division denominator (e.g. 8 = 1/8 beat). */
    this.snapDivision = 8;
    /** @type {number} Cursor position measured in beats. */
    this.cursorBeat = 0;
    /** @type {number} Cursor column (0 to 3). */
    this.cursorColumn = 0;
    /** @type {Array} Notes currently selected in the chart. */
    this.selectedNotes = [];
    /** @type {Array} Notes stored for copy and paste operations. */
    this.clipboard = [];
    /** @type {Array} Undo snapshots of the edited song and files. */
    this.story = [];
    /** @type {boolean} Whether a mouse area selection is in progress. */
    this.isAreaSelecting = false;
    /** @type {Object} Anchor column and beat of the active area selection. */
    this.areaSelectStart = { beat: 0, column: 0 };
    /** @type {number} Timestamp when the A button press started. */
    this.holdAStartTime = 0;
    /** @type {number|null} Beat where the held B placement started. */
    this.holdBStartTime = 0;
    /** @type {number} Timestamp of the last directional A-button hold. */
    this.holdADirectionTime = 0;
    /** @type {number|null} Beat where the held Select stop started. */
    this.holdSelectStartTime = 0;
    /** @type {number} Timestamp of the last cursor seek. */
    this.lastSeekTime = 0;
    /** @type {number} Minimum milliseconds between held cursor seeks. */
    this.seekCooldown = 72;
    /** @type {boolean} Whether chart audio playback is active. */
    this.isPlaying = false;
    /** @type {boolean} Whether a short preview is currently playing. */
    this.isPlayingPreview = false;
    /** @type {Function|null} Ends an active HTMLAudio preview. */
    this.previewEndHandler = null;
    /** @type {number|null} Timeout id for ending an HTMLAudio preview. */
    this.previewEndTimeoutId = null;
    /** @type {boolean} Whether a modal editor menu is visible. */
    this.menuVisible = false;
    /** @type {number} Timestamp when playback started. */
    this.playStartTime = 0;
    /** @type {number} Beat offset at the start of playback. */
    this.playOffset = 0;
    /** @type {Object|null} Legacy freeze preview reference. */
    this.freezePreview = null;
    /** @type {boolean} Whether B-button input is ignored until release. */
    this.ignoreBInput = false;
    
    /** @type {Object} Loaded media files keyed by purpose (audio, background, ...). */
    this.files = {
      audio: null,
      background: null,
      banner: null,
      lyrics: null,
      extra: {}
    };
    
    window.e = this;

    /** @type {Object} PadManiacs sidecar data containing markers and metadata. */
    this.padManiacsData = (typeof PadManiacsJSON !== "undefined") ? PadManiacsJSON.createEmpty() : { version: 1, markers: [] };
    if (!this.song.chart.markers) this.song.chart.markers = this.padManiacsData.markers; else this.padManiacsData.markers = this.song.chart.markers;
    /** @type {boolean} Whether the marker navigation overlay is active. */
    this.markerListActive = false;

    /** @type {Array<number>} Supported snap division denominators. */
    this.divisions = [1, 2, 4, 8, 12, 16, 24, 32, 48, 64, 96, 192];

    // File input element
    /** @type {HTMLInputElement} Hidden input element used for picking files. */
    this.fileInput = document.createElement("input");
    this.fileInput.type = "file";
  }

  /**
   * Builds the editor background, chart renderer, overlays, and info HUD.
   */
  create() {
    game.camera.fadeIn(0x000000);

    /** @type {BackgroundGradient} Ambient gradient shown behind the editor. */
    this.backgroundGradient = new BackgroundGradient();
    this.backgroundGradient.visible = true;

    /** @type {Phaser.Group} Layer containing background visual elements. */
    this.backgroundLayer = game.add.group();
    /** @type {CanvasBackground} Canvas-drawn background image sprite. */
    this.backgroundSprite = new CanvasBackground(0, 0);
    this.backgroundSprite.alpha = 0.3;
    this.backgroundLayer.addChild(this.backgroundSprite);
    /** @type {Object} Cache of background preview image/video elements by filename. */
    this.bgPreviewElements = {};
    /** @type {Object|null} Current background preview descriptor. */
    this.currentBgPreview = null;
    /** @type {string|null} Key identifying the current background preview. */
    this.currentBgPreviewKey = null;
    /** @type {number} Timestamp of the last video background preview draw. */
    this._bgVideoLastUpdate = 0;
    
    /** @type {ChartRenderer} Renders the chart and manages note visuals. */
    this.chartRenderer = new ChartRenderer(this, this.song, this.currentDifficultyIndex, {
      enableGameplayLogic: false,
      enableJudgement: false,
      enableInput: false,
      enableHealth: false,
      enableMissChecking: false,
      enableReceptors: true,
      enableBeatLines: true,
      enableSpeedRendering: true,
      enableBGRendering: true,
      judgeLineYFalling: 90,
      judgeLineYRising: 50,
      enableChartBackground: Account.settings.enableChartBackground || false,
      chartBackgroundOpacity: Account.settings.chartBackgroundOpacity || 0.3
    });
    
    /** @type {Metronome} Metronome helper for note timing feedback. */
    this.metronome = new Metronome(this);
    /** @type {BpmDetector} Tempo/BPM detector (independent, reusable). */
    if (!window._editorBpmDetector) window._editorBpmDetector = new BpmDetector();
    this.bpmDetector = window._editorBpmDetector;
        
    /** @type {Phaser.Graphics} Dimming overlay for the home screen. */
    this.homeOverlay = game.add.graphics(0, 0);
    this.homeOverlay.beginFill(0x000000, 0.5);
    this.homeOverlay.drawRect(0, 0, game.width, game.height);
    this.homeOverlay.endFill();
    this.homeOverlay.visible = false;

    /** @type {Phaser.Graphics} Dimming overlay for the chart info screen. */
    this.chartInfoOverlay = game.add.graphics(0, 0);
    this.chartInfoOverlay.beginFill(0x000000, 0.35);
    this.chartInfoOverlay.drawRect(0, 0, game.width, game.height);
    this.chartInfoOverlay.endFill();
    this.chartInfoOverlay.visible = false;

    /** @type {NavigationHint} On-screen hint bar with contextual button labels. */
    this.navigationHint = new NavigationHint('general');

    /** @type {Phaser.Graphics} Cursor rectangle drawn over the chart grid. */
    this.cursorSprite = game.add.graphics(0, 0);
    /** @type {Phaser.Graphics} Rectangle showing the mouse area selection. */
    this.selectionRect = game.add.graphics(0, 0);
    /** @type {Phaser.Graphics} Outline preview for hold placement. */
    this.freezePreviewSprite = game.add.graphics(0, 0);
    /** @type {Phaser.Graphics} Shaded preview for stop placement. */
    this.stopPreviewSprite = game.add.graphics(0, 0);
    this.updateCursorPosition();
    
    /** @type {Text} Lyric line overlay shown during playback. */
    this.lyricsText = new Text(game.width / 2, 106, "", FONTS.default_stroke);
    this.lyricsText.anchor.set(0.5);
    this.lyricsText.visible = false;
    
    /** @type {CanvasBackground} Canvas displaying the song banner preview. */
    this.bannerSprite = new CanvasBackground(8, 58);
    
    /** @type {Phaser.Sprite} Container for the media availability icons. */
    this.icons = game.add.sprite(8, 130);
    
    /** @type {Phaser.Sprite} Audio availability icon. */
    this.audioIcon = game.add.sprite(0, 0, "ui_editor_icons", 0);
    /** @type {Phaser.Sprite} Background availability icon. */
    this.bgIcon = game.add.sprite(9, 0, "ui_editor_icons", 1);
    /** @type {Phaser.Sprite} Banner availability icon. */
    this.bnIcon = game.add.sprite(9 + 9, 0, "ui_editor_icons", 2);
    /** @type {Phaser.Sprite} Lyrics availability icon. */
    this.lrcIcon = game.add.sprite(9 + 9 + 9, 0, "ui_editor_icons", 3);
    /** @type {Phaser.Sprite} Extra background media availability icon. */
    this.extraIcon = game.add.sprite(9 + 9 + 9 + 9, 0, "ui_editor_icons", 4);

    this.icons.addChild(this.audioIcon);
    this.icons.addChild(this.bgIcon);
    this.icons.addChild(this.bnIcon);
    this.icons.addChild(this.lrcIcon);
    this.icons.addChild(this.extraIcon);

    /** @type {Text} HUD text showing beat, BPM and selection information. */
    this.infoText = new Text(4, 4, "");
    /** @type {Text} HUD text showing the active background filename. */
    this.bgInfoText = new Text(0, 112, "", null, this.infoText);
    
    this.updateInfoText();
    
    // Create play/pause audio
    /** @type {HTMLAudioElement} Fallback audio element. */
    this.audio = document.createElement("audio");
    if (this.song.chart.audioUrl) {
      this.audio.src = this.song.chart.audioUrl;
    }

    /** @type {AudioContext|null} Web Audio context for editor playback/preview. */
    this.editorAudioCtx = null;
    /** @type {AudioBuffer|null} Decoded audio buffer for editor playback/preview. */
    this.audioBuffer = null;
    /** @type {AudioBufferSourceNode|null} Active playback source (SELECT). */
    this.playbackSource = null;
    /** @type {AudioBufferSourceNode|null} Active note placement preview source. */
    this.previewSource = null;
    /** @type {number} AudioContext time when playback started. */
    this.playbackStartCtxTime = 0;
    /** @type {number} Buffer offset (seconds) when playback started. */
    this.playbackStartOffset = 0;

    this.setupMenuBar();
    this.initalSetup();

    addonManager.executeStateBehaviors(this.constructor.name, this);
  }
  
  /**
   * Creates and initializes the top MenuBar used for mouse-driven editor commands.
   * Recreates any existing bar and populates it with the current section model.
   */ 
  setupMenuBar() {
    if (this.menuBar) this.menuBar.destroy();
    this.menuBar = new MenuBar({
      height: 10,
      autoHide: true,
      showDelay: 180,
      hideTimeout: 350,
      visibleOnStart: false,
      onRefresh: () => this.refreshMenuBar()
    });
    this.refreshMenuBar();
  }

  /**
   * Rebuilds MenuBar sections/items from current editor state.
   * Applies `condition` callbacks so items reflect screen, playback, selection and clipboard state.
   */
  refreshMenuBar() {
    if (!this.menuBar) return;
    const hasSelection = this.selectedNotes && this.selectedNotes.length > 0;
    const inChart = this.currentScreen === "chartEdit";
    const hasClipboard = this.clipboard && this.clipboard.length > 0;
    const canEditChart = inChart && !this.isPlaying;
    const diff = this.song?.chart?.difficulties?.[this.currentDifficultyIndex];
    const marker = inChart ? this.getMarker() : null;

    this.menuBar.setSections([
      {
        label: "File||Archivo",
        items: [
          { label: "New Song||Nueva Canción", callback: () => this.createNewSongAndReload() },
          { label: "Load Song||Cargar Canción", callback: () => this.loadSong() },
          { separator: true },
          { label: "Load Audio||Cargar Audio", callback: () => this.pickFile("audio/*", e => this.loadAudioFile(e.target.files[0]), () => {}) },
          { label: "Load Background||Cargar Fondo", callback: () => this.pickFile("image/*,video/*", e => this.loadBackgroundFile(e.target.files[0]), () => {}) },
          { label: "Load Banner||Cargar Banner", callback: () => this.pickFile("image/*", e => this.loadBannerFile(e.target.files[0]), () => {}) },
          { label: "Load Lyrics||Cargar Letras", callback: () => this.pickFile(".lrc", e => this.loadLyricsFile(e.target.files[0]), () => {}) },
          { separator: true },
          { label: "Save and Exit||Guardar y Salir", callback: () => this.saveAndExit(), condition: () => inChart },
          { label: "Exit Editor||Salir del Editor", callback: () => this.exitEditor(), condition: () => !inChart }
        ]
      },
      {
        label: "Edit||Editar",
        items: [
          { label: "Generate Steps||Generar pasos", callback: () => this.showStepGeneratorConfig(), condition: () => inChart },
          { separator: true, condition: () => inChart },
          { label: "Copy||Copiar", callback: () => this.copyNotes(this.selectedNotes), condition: () => canEditChart && hasSelection },
          { label: "Paste||Pegar", callback: () => this.pasteNotes(), condition: () => canEditChart && hasClipboard },
          { label: "Delete||Eliminar", callback: () => this.deleteSelectedNotes(), condition: () => canEditChart && hasSelection },
          { label: "Select All||Seleccionar todo", callback: () => this.selectAllNotes(), condition: () => canEditChart },
          { label: "Unselect All||Deseleccionar todo", callback: () => { this.selectedNotes = []; this.refreshSelectedNotes(); }, condition: () => canEditChart && hasSelection },
          { separator: true, condition: () => inChart },
          { label: () => (this.getMarker() ? "Remove Marker||Eliminar marcador" : "Add Marker||Añadir marcador"), callback: () => this.getMarker() ? this.removeMarker() : this.addMarker(), condition: () => inChart && !this.isPlaying },
          { label: "Markers||Marcadores", callback: () => this.openMarkerList(), condition: () => inChart },
          { separator: true },
          { label: "Metadata||Metadatos", callback: () => this.showMetadataEdit(), condition: () => !inChart },
          { label: "Charts||Charts", callback: () => this.showChartsMenu(), condition: () => !inChart }
        ]
      },
      {
        label: "View||Ver",
        items: [
          { label: () => (this.isPlaying ? "Pause||Pausar" : "Play||Reproducir"), callback: () => this.togglePlayback(), condition: () => inChart },
          { separator: true, condition: () => inChart },
          { label: "Snap 1/4", callback: () => this.setSnapDivision(4), condition: () => inChart },
          { label: "Snap 1/8", callback: () => this.setSnapDivision(8), condition: () => inChart },
          { label: "Snap 1/12", callback: () => this.setSnapDivision(12), condition: () => inChart },
          { label: "Snap 1/16", callback: () => this.setSnapDivision(16), condition: () => inChart },
          { label: "Snap 1/24", callback: () => this.setSnapDivision(24), condition: () => inChart },
          { label: "Snap 1/48", callback: () => this.setSnapDivision(48), condition: () => inChart },
          { separator: true, condition: () => inChart },
          { label: "Home||Inicio", callback: () => { if (inChart) this.saveAndExit(); else this.showHomeScreen(); } }
        ]
      },
      {
        label: "Export||Exportar",
        items: [
          { label: "StepMania Song||Canción StepMania", callback: () => this.exportSong() },
          { label: ".SM only||Solo .SM", callback: () => this.exportSmOnly() },
          { label: "Audio only||Solo audio", callback: () => this.exportAudioOnly() },
          { label: "Images & videos||Imágenes y videos", callback: () => this.exportBackgroundsOnly() },
          { label: "Videos only||Solo videos", callback: () => this.exportVideosOnly() }
        ]
      }
    ]);
  }

  /**
   * Sets the beat snap division used by cursor movement and placement.
   * @param {number} div - Division denominator (e.g. 4, 8, 16) present in `this.divisions`.
   */
  setSnapDivision(div) {
    if (!this.divisions) return;
    if (this.divisions.includes(div)) this.snapDivision = div;
    this.updateInfoText();
  }

  /**
   * Selects every note in the current difficulty chart.
   * Refreshes note visuals and editor info after selection.
   */
  selectAllNotes() {
    const notes = this.getCurrentChartNotes();
    this.selectedNotes = notes ? notes.slice() : [];
    this.refreshSelectedNotes();
    this.updateInfoText();
  }

  /**
   * Loads song media into memory and sets up mouse events and the home screen.
   */
  async initalSetup() {
    if (this.initializedWithSong) {
      this.showLoadingScreen(__("Setting up||Configurando"));
      this.files.audio = await FileTools.urlToBase64(this.song.chart.audioUrl);
      this.files.banner = await FileTools.urlToBase64(this.song.chart.bannerUrl);
      this.files.background = await FileTools.urlToBase64(this.song.chart.backgroundUrl);
      this.files.lyrics = this.song.chart.lyricsContent;
      this.song.chart.backgrounds.forEach(async bg => {
        if (bg.file != "" && bg.file != "-nosongbg-") {
          const fileContent = await FileTools.urlToBase64(bg.url);
          if (fileContent && fileContent != "") this.files.extra[bg.file] = fileContent;
        }
      });
      this.updateBanner(this.song.chart.bannerUrl);
      this.updateBackground(this.song.chart.backgroundUrl);
      this.refreshLyrics();
      this.hideLoadingScreen();
    }
    await this.loadPadManiacsData();
    if (this.song.chart.audioUrl) {
      await this.syncEditorAudio(this.song.chart.audioUrl);
    }
    this.setupMouseEvents();
    this.showHomeScreen();
  }
  
  /**
   * Registers the editor mouse handlers on the global mouse object.
   */
  setupMouseEvents() {
    mouse.onDown.add(this.onMouseDown, this);
    mouse.onUp.add(this.onMouseUp, this);
    mouse.onMove.add(this.onMouseMove, this);
    mouse.onWheel.add(this.onMouseWheel, this);
  }

  /**
   * Returns a fresh blank song object with default chart metadata and notes.
   * @returns {Object} A new empty song descriptor.
   */
  createNewSong() {
    return {
      chart: {
        title: "New Song",
        subtitle: "",
        artist: "Unknown Artist",
        titleTranslit: "",
        subtitleTranslit: "",
        artistTranslit: "",
        genre: "",
        credit: "",
        banner: "",
        bannerUrl: "",
        background: "",
        backgroundUrl: "",
        lyrics: "",
        lyricsContent: null,
        cdtitle: "",
        cdtitleUrl: "",
        audio: "",
        audioUrl: "",
        offset: 0,
        sampleStart: 0,
        sampleLength: 10,
        difficulties: [{ type: "Beginner", rating: "1" }],
        notes: { Beginner1: [] },
        bpmChanges: [{ beat: 0, bpm: 120, sec: 0 }],
        stops: [],
        backgrounds: [],
        markers: [],
        videoUrl: null
      },
      difficultyIndex: 0
    };
  }

  /**
   * Displays the main editor menu with file, edit, playtest, and export options.
   */
  showHomeScreen() {
    this.currentScreen = "metadata";
    this.clearUI();
    this.stopPlayback();
    if (this.refreshMenuBar) this.refreshMenuBar();
    this.navigationHint.updateHints('general');
    this.homeOverlay.visible = false;
    this.chartInfoOverlay.visible = true;
    this.bannerSprite.visible = true;
    
    const leftWidth = game.width / 2;
    const rightWidth = game.width / 2;
  
    /** @type {CarouselMenu} Main editor home menu. */
    this.mainCarousel = new CarouselMenu(0, 0, leftWidth, game.height / 2, {
      id: "editorMain",
      align: "left",
      bgcolor: "#9b59b6",
      fgcolor: "#ffffff",
      animate: true
    });
    game.onMenuIn && game.onMenuIn.dispatch('editorMain', this.mainCarousel);
    this.mainCarousel.menuName = 'editorMain';
  
    this.mainCarousel.addItem("(File|Archivo)", () => this.showFileMenu());
    this.mainCarousel.addItem("(Edit|Editar)", () => this.showEditMenu());
    this.mainCarousel.addItem("(Playtest|Probar)", () => this.playtest());
    this.mainCarousel.addItem("(Export|Exportar)", () => this.showExportMenu());
    this.mainCarousel.addItem("< (Exit|Salir)", () => this.exitEditor());
  
    this.mainCarousel.onCancel.add(() => this.exitEditor());
  
    /** @type {Text} Formatted song information shown on the home screen. */
    this.songInfoText = new Text(240 - 4, 4, this.getSongInfoText());
    this.songInfoText.anchor.x = 1;
    this.songInfoText.wrap(rightWidth - 8);
  
    this.updateInfoText();
  }
  
  /**
   * Draws the song banner image onto the banner sprite canvas.
   * @param {string} [url] - Image URL to render; a cleared canvas when null.
   */
  updateBanner(url = null) {
    this.bannerSprite.ctx.clearRect(0, 0, 96, 32);
    this.bannerSprite.dirty();
      
    if (url) {
      const img = new Image();
      img.onload = () => {
        this.bannerSprite.ctx.drawImage(img, 0, 0, 86, 32);
        this.bannerSprite.dirty();
      };
      img.src = url;
    }
  }
  
  /**
   * Returns opacity for BG preview elements based on account settings.
   * @param {boolean} isVideo - True for video backgrounds.
   * @returns {number} Opacity value in 0..1.
   */
  getBgPreviewOpacity(isVideo) {
    return isVideo ? (Account.settings.videoBackgroundOpacity ?? 0.5) : (Account.settings.backgroundOpacity ?? 0.5);
  }

  /**
   * Checks whether a filename has a supported video extension.
   * @param {string} name - File name/path.
   * @returns {boolean} True when filename looks like a video.
   */
  isVideoFilename(name) {
    return /\.(mp4|webm|ogv|ogg|mov|m4v|avi|mkv)$/i.test(String(name || ""));
  }

  /**
   * Clears current BG preview, pauses preview video and restores default gradient visibility.
   */
  clearBackgroundPreview() {
    if (this.bgPreviewVideo && this.bgPreviewVideo.pause) {
      try { this.bgPreviewVideo.pause(); } catch (e) {}
    }
    /** @type {HTMLVideoElement|null} Active background preview video element. */
    this.bgPreviewVideo = null;
    this.backgroundSprite.ctx.clearRect(0, 0, game.width, game.height);
    this.backgroundSprite.dirty();
    this.backgroundGradient.visible = true;
    this.backgroundSprite.alpha = 0.3;
  }

  /**
   * Draws an image/video element into the background preview canvas.
   * @param {HTMLImageElement|HTMLVideoElement} element - Media element to draw.
   */
  drawBackgroundPreviewElement(element) {
    if (!element || element.__errored) {
      this.clearBackgroundPreview();
      return;
    }
    try {
      this.backgroundSprite.ctx.drawImage(element, 0, 0, game.width, game.height);
      this.backgroundSprite.dirty();
    } catch (e) {
      element.__errored = true;
      this.clearBackgroundPreview();
    }
  }

  /**
   * Loads/caches an image for background preview and draws it when active.
   * @param {string} filename - Background filename key.
   * @param {string} url - Image URL/blob/data URL.
   */
  loadBgPreviewImage(filename, url) {
    if (!url || filename === "undefined") {
      this.clearBackgroundPreview();
      return;
    }
    const cached = this.bgPreviewElements[filename];
    if (cached && !cached.__errored) {
      this.bgPreviewVideo = null;
      this.drawBackgroundPreviewElement(cached);
      return;
    }
    const img = new Image();
    img.__type = "image";
    img.__url = url;
    img.onload = () => {
      this.bgPreviewElements[filename] = img;
      if (this.currentBgPreview && this.currentBgPreview.file === filename) {
        this.bgPreviewVideo = null;
        this.drawBackgroundPreviewElement(img);
      }
    };
    img.onerror = () => {
      img.__errored = true;
      this.bgPreviewElements[filename] = img;
      if (this.currentBgPreview && this.currentBgPreview.file === filename) this.clearBackgroundPreview();
    };
    img.src = url;
  }

  /**
   * Loads or reuses a video element for background preview and draws it when active.
   * @param {string} filename - Background filename key.
   * @param {string} url - Video URL/blob/data URL.
   */
  loadBgPreviewVideo(filename, url) {
    if (!url || filename === "undefined") {
      this.clearBackgroundPreview();
      return;
    }
    const cached = this.bgPreviewElements[filename];
    if (cached && !cached.__errored) {
      if (this.bgPreviewVideo && this.bgPreviewVideo !== cached) {
        try { this.bgPreviewVideo.pause(); } catch (e) {}
      }
      this.bgPreviewVideo = cached;
      this.backgroundGradient.visible = false;
      if (cached.readyState >= 2) this.drawBackgroundPreviewElement(cached);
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
      this.bgPreviewElements[filename] = video;
      if (this.currentBgPreview && this.currentBgPreview.file === filename) {
        if (this.bgPreviewVideo && this.bgPreviewVideo !== video) {
          try { this.bgPreviewVideo.pause(); } catch (e) {}
        }
        this.bgPreviewVideo = video;
        this.backgroundGradient.visible = false;
        this.drawBackgroundPreviewElement(video);
      }
    }, { once: true });
    video.onerror = () => {
      video.__errored = true;
      this.bgPreviewElements[filename] = video;
      if (this.currentBgPreview && this.currentBgPreview.file === filename) this.clearBackgroundPreview();
    };
    video.src = url;
  }

  /**
   * Applies a background descriptor to the preview layer, loading its media.
   * @param {Object} bg - Background descriptor with file, type, beat and optional url.
   */
  applyBgPreview(bg) {
    const file = bg && bg.file;
    if (!file || file === "-nosongbg-") {
      this.currentBgPreview = { file: file || "-nosongbg-", type: "image", beat: bg ? bg.beat : 0, activatedAt: 0 };
      this.clearBackgroundPreview();
      return;
    }
    this.currentBgPreview = bg;
    const isVideo = bg.type === "video" || this.isVideoFilename(file);
    this.backgroundSprite.alpha = this.getBgPreviewOpacity(isVideo);
    this.backgroundGradient.visible = !isVideo;
    const url = bg.url || (this.files.extra && this.files.extra[file]) || (file === this.song.chart.background ? this.song.chart.backgroundUrl : null);
    if (isVideo) this.loadBgPreviewVideo(file, url);
    else this.loadBgPreviewImage(file, url);
  }

  /**
   * Updates the background preview for the current time and beat.
   * @param {number} now - Current song time in seconds.
   * @param {number} beat - Current beat position.
   */
  updateBgPreview(now, beat) {
    const visible = this.currentScreen === "chartEdit" || this.currentScreen === "metadata";
    this.backgroundLayer.visible = visible;
    if (!visible) {
      if (this.bgPreviewVideo && this.bgPreviewVideo.pause) {
        try { this.bgPreviewVideo.pause(); } catch (e) {}
      }
      return;
    }

    let active = null;
    const chart = this.song && this.song.chart;
    if (chart) {
      const baseFile = chart.background;
      if (baseFile) {
        active = { file: baseFile, url: chart.backgroundUrl, type: this.isVideoFilename(baseFile) ? "video" : "image", beat: -Infinity };
      } else {
        active = { file: "-nosongbg-", type: "image", beat: -Infinity };
      }
      const bgs = Array.isArray(chart.backgrounds) ? chart.backgrounds : [];
      for (let i = 0; i < bgs.length; i++) {
        const bg = bgs[i];
        if (!bg) continue;
        if (beat >= bg.beat - 0.0001) active = bg;
      }
    }

    if (!active) {
      this.currentBgPreviewKey = null;
      this.clearBackgroundPreview();
      return;
    }

    const key = (active.beat != null ? active.beat : -1) + "|" + (active.file || "") + "|" + (active.type || "");
    if (key !== this.currentBgPreviewKey) {
      console.log(key, '->', this.currentBgPreviewKey);
      this.currentBgPreviewKey = key;
      this.applyBgPreview(active);
    }

    const isVideo = active.type === "video" || this.isVideoFilename(active.file);
    this.backgroundSprite.alpha = this.getBgPreviewOpacity(isVideo);

    if (isVideo && this.bgPreviewVideo && !this.bgPreviewVideo.__errored) {
      const video = this.bgPreviewVideo;
      if (this.isPlaying) {
        if (video.paused) {
          try { const p = video.play(); if (p && p.catch) p.catch(() => {}); } catch (e) {}
        }
        const activeBeat = (active.beat != null && isFinite(active.beat)) ? active.beat : 0;
        const startSec = this.chartRenderer ? this.chartRenderer.beatToSec(activeBeat) : 0;
        let target = Math.max(0, (now || 0) - startSec);
        if (isFinite(video.duration) && video.duration > 0) {
          target = target % video.duration;
          if (Math.abs((video.currentTime || 0) - target) > 0.2) {
            try { video.currentTime = target; } catch (e) {}
          }
        }
        if (game.time.now - (this._bgVideoLastUpdate || 0) >= 66) {
          this._bgVideoLastUpdate = game.time.now;
          if (video.readyState >= 2) this.drawBackgroundPreviewElement(video);
        }
      } else {
        if (!video.paused) {
          try { video.pause(); } catch (e) {}
        }
        const activeBeat = (active.beat != null && isFinite(active.beat)) ? active.beat : 0;
        const startSec = this.chartRenderer ? this.chartRenderer.beatToSec(activeBeat) : 0;
        let target = Math.max(0, (now || 0) - startSec);
        if (isFinite(video.duration) && video.duration > 0) target = target % video.duration;
        const cur = video.currentTime || 0;
        if (Math.abs(cur - target) > 0.05) {
          try { video.currentTime = target; } catch (e) {}
          const drawWhenReady = () => {
            if (this.bgPreviewVideo === video && video.readyState >= 2) this.drawBackgroundPreviewElement(video);
          };
          if (video.readyState >= 2) {
            drawWhenReady();
          } else {
            video.addEventListener('seeked', drawWhenReady, { once: true });
          }
        } else if (video.readyState >= 2) {
          this.drawBackgroundPreviewElement(video);
        }
      }
    } else if (this.bgPreviewVideo) {
      try { this.bgPreviewVideo.pause(); } catch (e) {}
      this.bgPreviewVideo = null;
    }
  }

  /**
   * Draws the song background image onto the background sprite canvas.
   * @param {string} [url] - Image URL to render; a cleared canvas when null.
   */
  updateBackground(url = null) {
    this.applyBgPreview({ file: url ? (this.song && this.song.chart ? this.song.chart.background : "background") : "-nosongbg-", url: url, type: "image", beat: -Infinity });
  }
  
  /**
   * Re-parses the current LRC lyrics into a synchronizable Lyrics object.
   */
  refreshLyrics() {
    this.lyrics = new Lyrics({
      textElement: this.lyricsText,
      maxLineLength: 25,
      lrc: this.files.lyrics || this.song.chart.lyricsContent || ""
    });
  }

  /**
   * Shows the file menu for loading audio, images, lyrics, and songs.
   */
  showFileMenu() {
    const carousel = new CarouselMenu(0, 0, game.width / 2, game.height / 2, {
      align: "left",
      bgcolor: "#3498db",
      fgcolor: "#ffffff",
      animate: true
    });
  
    carousel.addItem("(Load Audio|Cargar Audio)", () => this.pickFile("audio/*", e => this.loadAudioFile(e.target.files[0]), () => this.showFileMenu()));
    carousel.addItem("(Load Background|Cargar Fondo)", () => this.pickFile("image/*", e => this.loadBackgroundFile(e.target.files[0]), () => this.showFileMenu()));
    carousel.addItem("(Load Banner|Cargar Banner)", () => this.pickFile("image/*", e => this.loadBannerFile(e.target.files[0]), () => this.showFileMenu()));
    carousel.addItem("(Load Lyrics|Cargar Letras)", () => this.pickFile(".lrc", e => this.loadLyricsFile(e.target.files[0]), () => this.showFileMenu()));
    if (this.song.chart.backgrounds && this.song.chart.backgrounds.length > 0) {
      carousel.addItem("(Edit BG Changes|Editar Cambios de Fondo)", () => this.editBGChangeFiles());
    }
    carousel.addItem("(New Song|Nueva Canción)", () => this.createNewSongAndReload());
    carousel.addItem("(Load Song|Cargar Canción)", () => this.loadSong());
  
    game.onMenuIn && game.onMenuIn.dispatch("editorFile", carousel);
  
    carousel.addItem("< (Back|Volver)", () => this.showHomeScreen());
    carousel.onCancel.add(() => this.showHomeScreen());
    
    this.updateInfoText();
  }
  
  /**
   * Opens a directory picker and routes the chosen files to a callback.
   * @param {string} [accept] - Accepted file types filter.
   * @param {Function} [onConfirm] - Called with the change event after selection.
   * @param {Function} [onCancel] - Called when the picker is dismissed.
   */
  pickFolder(accept = "*", onConfirm, onCancel) {
    this.fileInput.accept = accept;
    this.fileInput.webkitdirectory = true;
    this.fileInput.multiple = true;

    this.fileInput.onchange = (e) => {
      onConfirm?.(e);
      this.fileInput.value = "";
    };

    this.fileInput.oncancel = (e) => {
      onCancel?.(e);
      this.fileInput.value = "";
    };

    this.fileInput.click();
  }
  
  /**
   * Opens a single-file picker and routes the chosen file to a callback.
   * @param {string} [accept] - Accepted file types filter.
   * @param {Function} [onConfirm] - Called with the change event after selection.
   * @param {Function} [onCancel] - Called when the picker is dismissed.
   */
  pickFile(accept = "*", onConfirm, onCancel) {
    this.fileInput.accept = accept;
    this.fileInput.webkitdirectory = false;
    this.fileInput.multiple = false;

    this.fileInput.onchange = (e) => {
      onConfirm?.(e);
      this.fileInput.value = "";
    };

    this.fileInput.oncancel = (e) => {
      onCancel?.(e);
      this.fileInput.value = "";
    };

    this.fileInput.click();
  }
  
  /**
   * Overlays a full-screen loading mask with dots and progress text.
   * @param {string} text - Label shown while loading.
   */
  showLoadingScreen(text) {
    // Destroy any existing loading screen
    if (this.loadingScreen) {
      this.loadingScreen.destroy();
    }
    
    // Create a new loading screen
    /** @type {Phaser.Graphics} Full-screen loading overlay. */
    this.loadingScreen = game.add.graphics(0, 0);
    this.loadingScreen.beginFill(0x000000, 1);
    this.loadingScreen.drawRect(0, 0, game.width, game.height);
    this.loadingScreen.endFill();

    // Create loading screen conteng
    /** @type {LoadingDots} Animated loading dots shown over the overlay. */
    this.loadingDots = new LoadingDots();
    this.loadingScreen.addChild(this.loadingDots);
    
    /** @type {ProgressText} Loading status label. */
    this.progressText = new ProgressText(text);
    this.loadingScreen.addChild(this.progressText);
  }
  
  /**
   * Removes the full-screen loading overlay if one is present.
   */
  hideLoadingScreen() {
    this.loadingScreen?.destroy();
    this.loadingDots?.destroy();
    this.progressText?.destroy();
    this.loadingScreen = null;
    this.loadingDots = null;
    this.progressText = null;
  }

  /**
   * Returns or creates the Web Audio context for editor playback/preview.
   * Reuses a shared context so decoded audio buffers remain valid across editor sessions.
   * @returns {AudioContext}
   */
  ensureEditorAudioContext() {
    if (window._editorAudioCtx && window._editorAudioCtx.state !== 'closed') {
      this.editorAudioCtx = window._editorAudioCtx;
      return this.editorAudioCtx;
    }
    if (!this.editorAudioCtx || this.editorAudioCtx.state === 'closed') {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      this.editorAudioCtx = new Ctx();
      window._editorAudioCtx = this.editorAudioCtx;
    }
    return this.editorAudioCtx;
  }

  /**
   * Decodes audio into memory for synchronized editor playback/preview.
   * Reuses cached data when the audio file has not changed.
   * @param {string} [url]
   */
  async syncEditorAudio(url) {
    const sourceUrl = url || (this.song && this.song.chart && this.song.chart.audioUrl);
    const cache = window._editorAudioSyncCache || (window._editorAudioSyncCache = { key: null, buffer: null });
    if (!sourceUrl) {
      this.audioBuffer = null;
      cache.key = null;
      cache.buffer = null;
      return;
    }
    if (cache.key === sourceUrl && cache.buffer) {
      this.audioBuffer = cache.buffer;
      return;
    }
    this.showLoadingScreen(__("Synchronizing Audio||Sincronizando Audio"));
    try {
      const ctx = this.ensureEditorAudioContext();
      const arrayBuffer = await FileTools.fetchUrlAsArrayBuffer(sourceUrl);
      this.audioBuffer = await ctx.decodeAudioData(arrayBuffer.slice(0));
      cache.key = sourceUrl;
      cache.buffer = this.audioBuffer;
    } catch (error) {
      console.error("Error synchronizing audio:", error);
      this.audioBuffer = null;
      cache.key = null;
      cache.buffer = null;
      notifications.show(__("Audio sync failed||Fallo al sincronizar audio"));
    }
    this.hideLoadingScreen();
  }

  /**
   * Returns the loaded audio duration in seconds.
   * @returns {number}
   */
  getEditorAudioDuration() {
    if (this.audioBuffer) return this.audioBuffer.duration;
    if (this.audio && !isNaN(this.audio.duration)) return this.audio.duration;
    return 0;
  }

  /**
   * Stops the active SELECT playback source.
   */
  stopPlaybackSource() {
    if (this.playbackSource) {
      try { this.playbackSource.onended = null; this.playbackSource.stop(); } catch (e) {}
      try { this.playbackSource.disconnect(); } catch (e) {}
      this.playbackSource = null;
    }
  }

  /**
   * Stops the active note placement preview source.
   */
  stopPreviewSource() {
    if (this.previewSource) {
      try { this.previewSource.onended = null; this.previewSource.stop(); } catch (e) {}
      try { this.previewSource.disconnect(); } catch (e) {}
      this.previewSource = null;
    }
  }
  
  /**
   * Opens a folder picker to import a song and increments the import stat.
   */
  loadSong() {
    this.pickFolder("*", e => this.processFiles(e.target.files), e => this.showFileMenu());
    
    Account.stats.totalImportedSongs ++;
  }

  /**
   * Shows the edit menu with chart and metadata editing options.
   */
  showEditMenu() {
    const carousel = new CarouselMenu(0, 0, game.width / 2, game.height / 2, {
      id: "editorEdit",
      align: "left",
      bgcolor: "#e67e22",
      fgcolor: "#ffffff",
      animate: true
    });
  
    carousel.addItem("(Charts|Charts)", () => this.showChartsMenu());
    carousel.addItem("(Metadata|Metadatos)", () => this.showMetadataEdit());
  
    game.onMenuIn && game.onMenuIn.dispatch("editorEdit", carousel);
    carousel.menuName = 'editorEdit';
  
    carousel.addItem("< (Back|Volver)", () => this.showHomeScreen());
    carousel.onCancel.add(() => this.showHomeScreen());
  }

  /**
   * Shows the project export menu, including StepMania song export.
   */
  showExportMenu() {
    const carousel = new CarouselMenu(0, 0, game.width / 2, game.height / 2, {
      id: "editorProject",
      align: "left",
      bgcolor: "#e67e22",
      fgcolor: "#ffffff",
      animate: true
    });
  
    carousel.addItem("(Export StepMania Song|Exportar Canción StepMania)", () => this.exportSong());
    carousel.addItem("(Export .SM only|Exportar solo .SM)", () => this.exportSmOnly());
    carousel.addItem("(Export audio only|Exportar solo audio)", () => this.exportAudioOnly());
    carousel.addItem("(Export images & videos|Exportar imágenes y videos)", () => this.exportBackgroundsOnly());
    carousel.addItem("(Export videos only|Exportar solo videos)", () => this.exportVideosOnly());
  
    game.onMenuIn && game.onMenuIn.dispatch("editorProject", carousel);
    carousel.menuName = 'editorProject';
  
    carousel.addItem("< (Back|Volver)", () => this.showHomeScreen());
    carousel.onCancel.add(() => this.showHomeScreen());
  }

  /**
   * Lists the song's difficulties with options to edit or add each one.
   */
  showChartsMenu() {
    window.mainCarousel?.destroy();
    
    const carousel = new CarouselMenu(0, 0, game.width / 2, game.height / 2, {
      align: "left",
      bgcolor: "#2ecc71",
      fgcolor: "#ffffff",
      animate: true
    });
  
    this.song.chart.difficulties.forEach((diff, index) => {
      const noteCount = this.song.chart.notes[diff.type + diff.rating]?.length || 0;
      carousel.addItem(__(`${diff.type} (${diff.rating}) - ${noteCount} (notes|notas)`), () => this.showChartOptions(index), { difficulty: diff, index: index });
    });
  
    carousel.addItem("+ (Add Difficulty|Agregar Dificultad)", () => this.addNewDifficulty());
  
    game.onMenuIn && game.onMenuIn.dispatch("editorCharts", carousel);
    carousel.menuName = 'editorCharts';
  
    carousel.addItem("< (Back|Volver)", () => this.showEditMenu());
    carousel.onCancel.add(() => this.showEditMenu());
  }

  /**
   * Shows the per-difficulty options of edit, retype, rate, or delete.
   * @param {number} difficultyIndex - Index of the difficulty to configure.
   */
  showChartOptions(difficultyIndex) {
    const carousel = new CarouselMenu(0, 0, game.width / 2, game.height / 2, {
      align: "left",
      bgcolor: "#f39c12",
      fgcolor: "#ffffff",
      animate: true
    });
  
    carousel.addItem("(Edit Chart|Editar Chart)", () => this.editChart(difficultyIndex));
    carousel.addItem("(Set Difficulty Type|Establecer Tipo de Dificultad)", () => this.setDifficultyType(difficultyIndex));
    carousel.addItem("(Set Difficulty Rating|Establecer Nivel de Dificultad)", () => this.setDifficultyRating(difficultyIndex));
    carousel.addItem("(Delete Difficulty|Eliminar Dificultad)", () => this.deleteDifficulty(difficultyIndex));
  
    game.onMenuIn && game.onMenuIn.dispatch("editorChartOptions", carousel);
    carousel.menuName = 'editorChartOptions';
  
    carousel.addItem("< (Back|Volver)", () => this.showChartsMenu());
    carousel.onCancel.add(() => this.showChartsMenu());
  }

  /**
   * Enters chart editing mode for the given difficulty.
   * @param {number} difficultyIndex - Index of the difficulty to edit.
   */
  editChart(difficultyIndex) {
    this.currentScreen = "chartEdit";
    this.currentDifficultyIndex = difficultyIndex;
    this.song.difficultyIndex = difficultyIndex;
    this.selectedNotes = [];
    this.clearUI();
    this.stopPlayback();
    this.homeOverlay.visible = false;
    this.chartInfoOverlay.visible = false;
    this.bannerSprite.visible = false;
    this.currentBgPreviewKey = null;
    this.navigationHint.updateHints('editor');

    this.chartRenderer.load(this.song, this.currentDifficultyIndex);

    this.updateInfoText();
  }
  
  /**
   * Shows the playtest menu listing each difficulty to test.
   */
  playtest() {
    const carousel = new CarouselMenu(0, 0, game.width / 2, game.height / 2, {
      align: "left",
      bgcolor: "#2ecc71",
      fgcolor: "#ffffff",
      animate: true
    });
  
    this.song.chart.difficulties.forEach((diff, index) => {
      const noteCount = this.song.chart.notes[diff.type + diff.rating]?.length || 0;
      carousel.addItem(__(`${diff.type} (${diff.rating}) - ${noteCount} (notes|notas)`), () => this.startPlaytest(index), { difficulty: diff, index: index });
    });
  
    game.onMenuIn && game.onMenuIn.dispatch("editorPlaytest", carousel);
    carousel.menuName = 'editorPlaytest';
  
    carousel.addItem("< (Back|Volver)", () => this.showHomeScreen());
    carousel.onCancel.add(() => this.showHomeScreen());
  }
  
  /**
   * Launches the Play state with the chosen chart for a test run.
   * @param {number} difficultyIndex - Index of the difficulty to playtest.
   */
  startPlaytest(difficultyIndex) {
    // Clean up any note sprites before switching to play state
    this.getCurrentChartNotes().forEach(note => this.chartRenderer.killNote(note));

    game.state.start(
      "Play",
      true,
      false,
      {
        chart: this.song.chart,
        difficultyIndex
      },
      difficultyIndex,
      true
    );
  }

  /**
   * Refreshes the HUD text with cursor, beat, BPM, and note information.
   */
  updateInfoText() {
    if (this.currentScreen === "chartEdit") {
      const diff = this.song.chart.difficulties[this.currentDifficultyIndex];
      const noteCount = this.song.chart.notes[diff.type + diff.rating]?.length || 0;
      const currentTime = this.chartRenderer.beatToSec(this.cursorBeat);
      const formatedTime = TimeUtils.formatTime(currentTime);
      const currentBpm = this.chartRenderer ? this.chartRenderer.getCurrentBPM(this.cursorBeat) : "---";
  
      const text = this.isPlaying
        ? __(
            `(Playing|Reproduciendo)
 (TIME|TIEMPO): ${formatedTime}
 (BEAT|BEAT): ${this.cursorBeat.toFixed(0)}
 (BPM|BPM): ${currentBpm}`
          )
        : __(
            `(EDITING|EDITANDO): ${diff.type} (${diff.rating})
 (SNAP|SNAP): 1/${this.snapDivision}
 (TIME|TIEMPO): ${formatedTime}
 (BEAT|BEAT): ${this.cursorBeat.toFixed(3)}
 (BPM|BPM): ${currentBpm}
 (NOTES|NOTAS): ${noteCount}
 (SELECTED|SELECCIONADAS): ${this.selectedNotes.length}`
          );
      
      const bgText = __(`(BG|Fondo): ${this.getCurrentBgFileName()}`) + (this.isPlaying && this.metronome.enabled ? `\nMETRONOME: ${this.metronome.mode}`: '');
      
      if (text != this.infoText.texture.text) this.infoText.write(text);
      if (bgText != this.bgInfoText.texture.text) this.bgInfoText.write(bgText, 45);
      
      this.infoText.visible = true;
    } else {
      this.infoText.visible = false;
      
      if (this.songInfoText) {
        this.songInfoText.write(this.getSongInfoText());
        this.songInfoText.wrap(game.width / 2 - 8);
      }
    }
  }
  
  /**
   * Returns the background file name that applies at the current cursor beat.
   * @returns {string} The active background file name.
   */
  getCurrentBgFileName() {
    let filename = this.song.chart.background;
    
    const queue = [];
    
    // Check for background(s) needed for this beat
    this.song.chart.backgrounds.forEach(bg => {
      if (this.cursorBeat >= bg.beat) {
        queue.push(bg.file);
      }
    });
    
    return queue.pop() || filename;
  }

  /**
   * Redraws the cursor rectangle at the current column and judge line.
   */
  updateCursorPosition() {
    this.cursorSprite.clear();

    if (!this.isAreaSelecting && !this.isPlaying) {
      const leftOffset = this.chartRenderer.calculateLeftOffset();
      const x = leftOffset + this.cursorColumn * (this.chartRenderer.COLUMN_SIZE + this.chartRenderer.COLUMN_SEPARATION);
      const y = this.chartRenderer.JUDGE_LINE;

      this.cursorSprite.lineStyle(1, 0xffffff, 0.5);
      this.cursorSprite.drawRect(x, y - this.chartRenderer.COLUMN_SIZE / 2, this.chartRenderer.COLUMN_SIZE, this.chartRenderer.COLUMN_SIZE);

      this.cursorSprite.endFill();
    }
  }

  /**
   * Redraws the selection rectangle for the active area selection.
   */
  updateSelectionRect() {
    this.selectionRect.clear();

    if (this.isAreaSelecting) {
      const leftOffset = this.chartRenderer.calculateLeftOffset();
      const startX = leftOffset + this.areaSelectStart.column * (this.chartRenderer.COLUMN_SIZE + this.chartRenderer.COLUMN_SEPARATION);
      const endX = leftOffset + this.cursorColumn * (this.chartRenderer.COLUMN_SIZE + this.chartRenderer.COLUMN_SEPARATION);

      const startY = this.chartRenderer.getYPos(this.getCurrentTime().now, this.getCurrentTime().beat, this.areaSelectStart.beat);
      const endY = this.chartRenderer.getYPos(this.getCurrentTime().now, this.getCurrentTime().beat, this.cursorBeat);

      const x = Math.min(startX, endX);
      const y = Math.min(startY, endY);
      const width = Math.abs(endX - startX) + this.chartRenderer.COLUMN_SIZE;
      const height = Math.abs(endY - startY);

      this.selectionRect.lineStyle(1, 0x00ffff, 0.8);
      this.selectionRect.drawRect(x, y, width, height);
      this.selectionRect.endFill();
    }
  }

  /**
   * Redraws the hold drag preview while the hold key is held.
   */
  updateFreezePreview() {
    this.freezePreviewSprite.clear();

    if (!this.isPlaying && gamepad.held.b && this.holdBStartTime !== null) {
      const currentBeat = this.getCurrentTime().beat;
      const startBeat = this.holdBStartTime;
      const duration = currentBeat - startBeat;

      if (Math.abs(duration) > 0.001) {
        const leftOffset = this.chartRenderer.calculateLeftOffset();
        const x = leftOffset + this.cursorColumn * (this.chartRenderer.COLUMN_SIZE + this.chartRenderer.COLUMN_SEPARATION);

        const startY = this.chartRenderer.getYPos(this.getCurrentTime().now, this.getCurrentTime().beat, startBeat);
        const endY = this.chartRenderer.getYPos(this.getCurrentTime().now, this.getCurrentTime().beat, currentBeat);

        const y = Math.min(startY, endY);
        const height = Math.abs(endY - startY);

        const alpha = 0.8 + 0.2 * Math.sin(Date.now() * 0.01);

        this.freezePreviewSprite.lineStyle(4, 0x00ff00, alpha);
        this.freezePreviewSprite.drawRect(x, y, this.chartRenderer.COLUMN_SIZE, height);
        this.freezePreviewSprite.endFill();
      }
    }
  }
  
  /**
   * Redraws the stop preview while the stop key combination is held.
   */
  updateStopPreview() {
    this.stopPreviewSprite.clear();

    if (!this.isPlaying && gamepad.held.select && this.holdSelectStartTime !== null) {
      const currentBeat = this.getCurrentTime().beat;
      const startBeat = this.holdSelectStartTime;
      const duration = currentBeat - startBeat;

      if (Math.abs(duration) > 0.001) {
        const leftOffset = this.chartRenderer.calculateLeftOffset();
        const x = leftOffset;
        const width = this.chartRenderer.calculateFullWidth();

        const startY = this.chartRenderer.getYPos(this.getCurrentTime().now, this.getCurrentTime().beat, startBeat);
        const endY = this.chartRenderer.getYPos(this.getCurrentTime().now, this.getCurrentTime().beat, currentBeat);

        const y = Math.min(startY, endY);
        const height = Math.abs(endY - startY);

        const alpha = 0.5 + 0.2 * Math.sin(Date.now() * 0.01);

        this.stopPreviewSprite.beginFill(0xff00ff, alpha);
        this.stopPreviewSprite.drawRect(x, y, width, height);
        this.stopPreviewSprite.endFill();
      }
    }
  }

  /**
   * Returns the current snap division limited to the finest supported grid.
   * @returns {number} Effective snap division denominator.
   */
  getSnapDivision() {
    return Math.max(1, Math.min(192, Number(this.snapDivision) || 4));
  }

  /**
   * Returns the grid division size used for snapping.
   * @returns {number} Division size in beats.
   */
  getDivisionSize() {
    return 4 / this.getSnapDivision();
  }

  /**
   * Snaps a beat value to a grid division.
   * @param {number} beat - Beat value to snap.
   * @param {number} [division] - Grid denominator; defaults to the active snap.
   * @returns {number} The snapped beat value.
   */
  getSnappedBeat(beat, division = this.getSnapDivision()) {
    const d = Math.max(1, Math.min(192, Number(division) || 4));
    const value = Number(beat);
    if (!isFinite(value)) return 0;
    const index = Math.round((value * d) / 4);
    return Math.max(0, parseFloat(((index * 4) / d).toFixed(10)));
  }

  /**
   * Returns whether a beat falls outside the finest valid plane grid.
   * @param {number} beat - Beat position to test.
   * @returns {boolean} True when the beat is not aligned to the finest grid.
   */
  isOffGridBeat(beat) {
    const value = Number(beat);
    if (!isFinite(value)) return false;
    return Math.abs(value - this.getSnappedBeat(value, 192)) > 1e-6;
  }

  /**
   * Finds a nearby off-grid event without moving the editing cursor off-grid.
   * @param {Array} events - Event array to search.
   * @param {Function|null} [matches] - Optional additional event predicate.
   * @param {number} [beat] - Beat anchor; defaults to the current cursor beat.
   * @returns {Object|undefined} The nearest matching off-grid event, if any.
   */
  findNearbyOffGridEvent(events, matches = null, beat = this.cursorBeat) {
    if (!Array.isArray(events)) return undefined;
    const anchor = isFinite(beat) ? Number(beat) : 0;
    const tolerance = this.getDivisionSize() / 2;
    let nearest;
    let nearestDistance = Infinity;

    for (const event of events) {
      if (!event || !isFinite(event.beat) || !this.isOffGridBeat(event.beat)) continue;
      if (matches && !matches(event)) continue;
      const distance = Math.abs(event.beat - anchor);
      if (distance <= tolerance + 1e-9 && distance < nearestDistance) {
        nearest = event;
        nearestDistance = distance;
      }
    }

    return nearest;
  }

  /**
   * Moves a beat by delta steps and returns the next/previous grid line.
   * Always advances at least one grid line in the movement direction.
   * @param {number} beat - Current beat.
   * @param {number} deltaBeat - Signed beat delta (typically +/-getDivisionSize()).
   * @returns {number} Target snapped beat.
   */
  getSteppedBeat(beat, deltaBeat) {
    const d = this.getSnapDivision();
    const step = 4 / d;
    if (!d || !isFinite(step) || step <= 0 || !isFinite(deltaBeat) || deltaBeat === 0) {
      return this.getSnappedBeat(beat);
    }
    const dir = deltaBeat > 0 ? 1 : -1;
    const steps = Math.max(1, Math.round(Math.abs(deltaBeat) / step));
    const base = (beat * d) / 4;
    const eps = 1e-6;
    const snappedBase = Math.round(base);
    let index;
    if (Math.abs(base - snappedBase) <= eps) {
      index = snappedBase + dir * steps;
    } else if (dir > 0) {
      index = Math.floor(base + eps) + steps;
    } else {
      index = Math.ceil(base - eps) - steps;
    }
    return Math.max(0, parseFloat(((index * 4) / d).toFixed(10)));
  }

  /**
   * Returns the current time and beat, from playback or the cursor position.
   * @returns {Object} Object with now (seconds) and beat fields.
   */
  getCurrentTime() {
    if (this.isPlaying) {
      const chartOffset = this.song.chart.offset || 0;
      let currentTime;

      if (this.audioBuffer && this.editorAudioCtx && this.playbackSource) {
        const audioPos = this.playbackStartOffset + (this.editorAudioCtx.currentTime - this.playbackStartCtxTime);
        currentTime = audioPos + chartOffset - this.getAudioOffset();
      } else if (this.audio && this.audio.src && !isNaN(this.audio.currentTime)) {
        currentTime = this.audio.currentTime
          + chartOffset
          - this.getAudioOffset();
      } else {
        currentTime = ((game.time.now - this.playStartTime + (chartOffset*1000)) / 1000) + this.playOffset;
      }

      const currentBeat = this.chartRenderer.secToBeat(currentTime);
      return {
        now: currentTime,
        beat: currentBeat
      };
    } else {
      const currentTime = this.chartRenderer.beatToSec(this.cursorBeat);
      return {
        now: currentTime,
        beat: this.cursorBeat
      };
    }
  }
  
  /**
   * Returns whether editor chart input should be ignored.
   * Blocks input while modal/editor menus are visible or MenuBar is active/hovered.
   * @returns {boolean} True when chart editing input must not be processed.
   */
  isEditorInputBlocked() {
    return !!(this.menuVisible || (this.menuBar && this.menuBar.isMenuActive && this.menuBar.isMenuActive()));
  }

  /**
   * Processes gamepad input for chart editing actions.
   * Handles selection, note placement, cursor movement, playback and menu shortcuts,
   * unless input is blocked by active menus.
   */
  handleChartEditInput() {
    if (this.markerListActive) {
      this.handleMarkerListInput();
      return;
    }
    if (this.isEditorInputBlocked()) return;

    const { now, beat } = this.getCurrentTime();

    // Handle A button - selection
    if (gamepad.pressed.a && !gamepad.held.b) {
      this.holdAStartTime = game.time.now;
      this.startSingleSelect();
    }

    if (gamepad.released.a) {
      const holdDuration = game.time.now - this.holdAStartTime;

      if (holdDuration < 300 && !this.isAreaSelecting) {
        // Single tap - toggle selection
        this.toggleNoteSelection();
      } else if (this.isAreaSelecting) {
        // End area selection
        this.endAreaSelection();
      }
    }

    // Handle B button  placement
    if (this.ignoreBInput) {
      this.holdBStartTime = null;
      if (gamepad.released.b || (!gamepad.held.b && !gamepad.pressed.b)) {
        this.ignoreBInput = false;
      }
    } else {
      if (gamepad.pressed.b && !gamepad.held.a) {
        this.holdBStartTime = beat;
      }

      if (gamepad.released.b) {
        if (this.holdBStartTime == null || !isFinite(this.holdBStartTime)) {
          this.holdBStartTime = null;
        } else {
          const holdDuration = beat - this.holdBStartTime;

          if (Math.abs(holdDuration) == 0) {
            // Single tap - place note
            this.placeNote(this.cursorColumn, this.cursorBeat);
          } else {
            // Long press - place freeze
            const freezeStart = holdDuration > 0 ? this.holdBStartTime : this.holdBStartTime + holdDuration;

            this.placeFreeze(this.cursorColumn, freezeStart, Math.abs(holdDuration));
          }
          this.holdBStartTime = null;
        }
      }
    }

    if (!this.isPlaying) {
      if (gamepad.held.a && (gamepad.pressed.up || gamepad.pressed.down)) {
        if (!this.isAreaSelecting) {
          this.startAreaSelection();
        }
      } else if (gamepad.held.a && (gamepad.pressed.left || gamepad.pressed.right)) {
        if (!this.isAreaSelecting) {
          this.changeSnapDivision(gamepad.pressed.left ? -1 : 1);
          this.holdADirectionTime = game.time.now;
        } else {
          if (gamepad.pressed.left) {
            this.moveCursor(-1, 0);
          }
          if (gamepad.pressed.right) {
            this.moveCursor(1, 0);
          }
        }
      } else {
        if (gamepad.pressed.left) {
          this.moveCursor(-1, 0);
        }
        if (gamepad.pressed.right) {
          this.moveCursor(1, 0);
        }
      }
    }

    // Handle cursor movement
    if (game.time.now - this.lastSeekTime > this.seekCooldown) {
      if (gamepad.held.up) {
        this.moveCursor(0, -this.getDivisionSize() * this.chartRenderer.DIRECTION);
        this.lastSeekTime = game.time.now;
      }
      if (gamepad.held.down) {
        this.moveCursor(0, this.getDivisionSize() * this.chartRenderer.DIRECTION);
        this.lastSeekTime = game.time.now;
      }
    }

    // Handle SELECT button
    if (gamepad.pressed.select && !gamepad.held.start) {
      this.holdSelectStartTime = beat;
    }
    
    if (gamepad.released.select) {
      const stopDuration = beat - this.holdSelectStartTime;

      if (this.isPlaying || Math.abs(stopDuration) == 0) {
        // Single tap - toggle playback
        this.togglePlayback();
        this.updateCursorPosition();
      } else {
        // Long press - add stop
        const stopBeat = this.getSnappedBeat(stopDuration > 0 ? this.holdSelectStartTime : this.holdSelectStartTime + stopDuration);
        
        this.song.chart.stops.push({
          beat: stopBeat,
          len: this.chartRenderer.beatToSec(stopDuration),
          sec: this.chartRenderer.beatToSec(stopBeat)
        });
        this.song.chart.stops.sort((a, b) => a.beat - b.beat);
        this.rearrangeNotes();
        this.updateInfoText();
        
        this.holdSelectStartTime = null;
      }
    }
    
    // Metronome controls
    if (this.isPlaying) {
      if (gamepad.pressed.start) {
        this.metronome.toggle();
      }
      if (this.metronome.enabled) {
        if (gamepad.pressed.left) {
          this.metronome.previousMode();
        }
        if (gamepad.pressed.right) {
          this.metronome.nextMode();
        }
      }
    }

    // Handle context menu with START
    if (gamepad.pressed.start && !gamepad.held.select) {
      this.showContextMenu();
    }

    // Update visuals
    this.updateSelectionRect();
    this.updateFreezePreview();
    this.updateStopPreview();
  }

  /**
   * Starts or stops chart playback depending on the current state.
   */
  togglePlayback() {
    if (this.isPlaying) {
      this.stopPlayback();
    } else {
      this.startPlayback();
    }
    this.updateInfoText();
  }

  /**
   * Begins playback from the cursor position and starts the audio.
   */
  startPlayback() {
    this.isPlaying = true;
    this.playStartTime = game.time.now;
    this.playOffset = this.chartRenderer.beatToSec(this.cursorBeat);
    this.navigationHint.visible = false;

    this.getCurrentChartNotes().forEach(note => (note.hitEffectShown = false));

    if (this.previewEndTimeoutId) {
      clearTimeout(this.previewEndTimeoutId);
      this.previewEndTimeoutId = null;
    }
    this.previewEndHandler = null;
    this.stopPreviewSource();
    this.stopPlaybackSource();

    if (this.audioBuffer) {
      const ctx = this.ensureEditorAudioContext();
      if (ctx.state === "suspended") ctx.resume().catch(() => {});
      const chartOffset = this.song.chart.offset || 0;
      const offset = Math.max(0, Math.min(this.playOffset - chartOffset + this.getAudioOffset(), this.audioBuffer.duration));
      const source = ctx.createBufferSource();
      source.buffer = this.audioBuffer;
      source.connect(ctx.destination);
      source.onended = () => {
        if (this.playbackSource === source) {
          this.playbackSource = null;
          if (this.isPlaying) this.stopPlayback();
        }
      };
      this.playbackSource = source;
      this.playbackStartCtxTime = ctx.currentTime;
      this.playbackStartOffset = offset;
      try {
        source.start(0, offset);
      } catch (e) {
        this.playbackSource = null;
      }
    } else if (this.audio && this.audio.src) {
      const chartOffset = this.song.chart.offset || 0;
      const targetTime = Math.max(0, this.playOffset - chartOffset + this.getAudioOffset());
      this.audio.currentTime = targetTime;
      this.audio.play().catch(() => {});
    }
    
    this.metronome.resetNoteMode();
  }

  /**
   * Halts playback and snaps the cursor back to the played position.
   */
  stopPlayback() {
    this.isPlaying = false;
    this.navigationHint.visible = true;

    this.stopPlaybackSource();
    if (this.audio && this.audio.src) {
      try { this.audio.pause(); } catch (e) {}
    }

    // Snap cursor to current position
    if (this.playStartTime > 0) {
      this.snapCursor();
      this.updateCursorPosition();
    }
    this.playStartTime = 0;
  }

  /**
   * Cancels an active preview and removes its end handler.
   * @param {boolean} [pause] - Whether to pause audio using the active handler.
   */
  abortPreview(pause = true) {
    if (this.previewEndTimeoutId) {
      clearTimeout(this.previewEndTimeoutId);
      this.previewEndTimeoutId = null;
    }
    if (this.previewEndHandler) {
      const handler = this.previewEndHandler;
      this.previewEndHandler = null;
      if (pause) handler();
    } else {
      this.previewEndHandler = null;
    }
    this.stopPreviewSource();
  }

  /**
   * Plays a short audio preview window from a start time.
   * @param {number} start - Start time in seconds.
   * @param {number} length - Preview duration in seconds.
   */
  playPreview(start, length) {
    if (this.isPlaying) return;

    const chartOffset = this.song.chart.offset || 0;
    const targetTime = Math.max(0, start - chartOffset + this.getAudioOffset());

    if (this.previewEndTimeoutId) {
      clearTimeout(this.previewEndTimeoutId);
      this.previewEndTimeoutId = null;
    }
    this.previewEndHandler = null;
    this.stopPreviewSource();

    if (this.audioBuffer) {
      const ctx = this.ensureEditorAudioContext();
      if (ctx.state === "suspended") ctx.resume().catch(() => {});
      const offset = Math.max(0, Math.min(targetTime, this.audioBuffer.duration));
      const duration = Math.max(0, Math.min(length, this.audioBuffer.duration - offset));
      if (duration <= 0) return;
      const source = ctx.createBufferSource();
      source.buffer = this.audioBuffer;
      source.connect(ctx.destination);
      source.onended = () => {
        if (this.previewSource === source) this.previewSource = null;
      };
      this.previewSource = source;
      try {
        source.start(0, offset, duration);
      } catch (e) {
        this.previewSource = null;
      }
      return;
    }

    if (!this.audio || !this.audio.src) return;

    try { this.audio.currentTime = targetTime; } catch (e) {}

    const endPreview = () => {
      try { this.audio.pause(); } catch (e) {}
      this.previewEndHandler = null;
      this.previewEndTimeoutId = null;
    };
    this.previewEndHandler = endPreview;

    const startTimer = () => {
      this.previewEndTimeoutId = setTimeout(() => {
        if (this.previewEndHandler === endPreview) endPreview();
      }, length * 1000);
    };

    if (this.audio.paused) {
      const p = this.audio.play();
      if (p && typeof p.then === "function") {
        p.then(startTimer).catch(() => {});
      } else {
        startTimer();
      }
    } else {
      startTimer();
    }
  }

  /**
   * Snaps the cursor beat to the nearest grid division.
   * @param {number} [beat] - Beat to snap; defaults to the current cursor beat.
   */
  snapCursor(beat) {
    this.cursorBeat = this.getSnappedBeat(beat !== undefined ? beat : this.cursorBeat);
  }

  /**
   * Moves the editing cursor by a column and beat delta, clamped to the grid.
   * @param {number} deltaX - Column change (-1, 0, or 1).
   * @param {number} deltaBeat - Beat change; positive moves forward.
   */
  moveCursor(deltaX, deltaBeat) {
    this.cursorColumn = Phaser.Math.clamp(this.cursorColumn + deltaX, 0, 3);

    if (deltaBeat !== 0) {
      this.cursorBeat = this.getSteppedBeat(this.cursorBeat, deltaBeat);
      if (this.chartRenderer && this.chartRenderer.seek) this.chartRenderer.seek(this.cursorBeat, { smooth: true, ease: 'Bounce', duration: 90 });
    }

    this.chartRenderer.cleanupAllLines();
    this.updateCursorPosition();
    this.updateInfoText();
  }

  /**
   * Clears any active area selection state.
   */
  startSingleSelect() {
    this.isAreaSelecting = false;
  }

  /**
   * Begins an area selection anchored at the current cursor position.
   */
  startAreaSelection() {
    this.isAreaSelecting = true;
    this.areaSelectStart.beat = this.cursorBeat;
    this.areaSelectStart.column = this.cursorColumn;
  }

  /**
   * Finishes the selection rectangle and collects the notes inside it.
   */
  endAreaSelection() {
    this.isAreaSelecting = false;
    const areaSelectEnd = { beat: this.cursorBeat, column: this.cursorColumn };

    const startBeat = Math.min(this.areaSelectStart.beat, areaSelectEnd.beat);
    const endBeat = Math.max(this.areaSelectStart.beat, areaSelectEnd.beat);
    const startCol = Math.min(this.areaSelectStart.column, areaSelectEnd.column);
    const endCol = Math.max(this.areaSelectStart.column, areaSelectEnd.column);

    const diff = this.song.chart.difficulties[this.currentDifficultyIndex];
    const notes = this.song.chart.notes[diff.type + diff.rating] || [];

    this.selectedNotes = notes.filter(note => note.beat >= startBeat && note.beat <= endBeat && note.column >= startCol && note.column <= endCol);

    this.updateCursorPosition();
    this.updateInfoText();
  }

  /**
   * Toggles selection of the note at the current cursor; clears when none.
   */
  toggleNoteSelection() {
    const noteAtCursor = this.getNoteAt(this.cursorColumn, this.cursorBeat);

    if (noteAtCursor) {
      const index = this.selectedNotes.indexOf(noteAtCursor);
      if (index > -1) {
        this.selectedNotes.splice(index, 1);
      } else {
        this.selectedNotes.push(noteAtCursor);
      }
    } else {
      this.selectedNotes = [];
    }

    this.updateInfoText();
  }

  /**
   * Plays an audio preview for the given note and its duration.
   * @param {Object} note - Note object used to derive the preview window.
   */
  previewNote(note) {
    const start = note.sec;
    const duration = note.secLength ? note.secLength : this.chartRenderer.beatToSec(this.getDivisionSize());
    this.playPreview(start, duration);

    if (note.type === "2" || note.type === "4") {
      // TODO: Draw a explosion sprite from freeze start to end
    }
  }

  /**
   * Places a tap note at a column and beat, replacing an existing note when set.
   * @param {number} column - Column (0 to 3) for the note.
   * @param {number} beat - Beat position for the note.
   * @param {boolean} [replace] - Replace an existing note at the same spot.
   * @param {boolean} [mine] - Place a mine instead of a tap note.
   * @param {boolean} [quick] - Skip preview effects and sort/refresh work.
   */
  placeNote(column, beat, replace = false, mine = false, quick = false) {
    if (this.isPlaying) return;

    beat = this.getSnappedBeat(beat);
    const diff = this.song.chart.difficulties[this.currentDifficultyIndex];
    const notes = this.song.chart.notes[diff.type + diff.rating] || [];

    const existingNote = notes.find(note => note.column === column && Math.abs(note.beat - beat) < 0.001);

    if (existingNote) {
      this.chartRenderer.killNote(existingNote);
      const index = notes.indexOf(existingNote);
      notes.splice(index, 1);

      const selectedIndex = this.selectedNotes.indexOf(existingNote);
      if (selectedIndex > -1) {
        this.selectedNotes.splice(selectedIndex, 1);
      }

      if (replace) {
        const newNote = {
          type: mine ? "M" : "1",
          beat: beat,
          sec: this.chartRenderer.beatToSec(beat),
          column: column
        };
        
        notes.push(newNote);
        
        if (!quick) {
          this.previewNote(newNote);
        }
      } 
      
      if (!quick) {
        this.playExplosionEffect(column);
      }
    } else {
      const newNote = {
        type: mine ? "M" : "1",
        beat: beat,
        sec: this.chartRenderer.beatToSec(beat),
        column: column
      };
      notes.push(newNote);
      if (!quick) {
        this.playExplosionEffect(column);
        this.previewNote(newNote);
      }
    }
    
    Account.stats.totalPlacedArrows ++;
    
    if (!quick) {
      this.sortNotes();
      this.refreshMetronome();
      this.updateInfoText();
    }
  }

  /**
   * Places a hold or roll note spanning a beat duration.
   * @param {number} column - Column (0 to 3) for the freeze.
   * @param {number} startBeat - Starting beat of the freeze.
   * @param {number} duration - Number of beats the freeze spans.
   * @param {string} [type] - Note type ('2' for hold, '4' for roll).
   * @param {boolean} [quick] - Skip preview effects and sort/refresh work.
   */
  placeFreeze(column, startBeat, duration, type = "2", quick = false) {
    if (this.isPlaying) return;

    const snappedStart = this.getSnappedBeat(startBeat);
    const snappedEnd = Math.max(snappedStart, this.getSnappedBeat(startBeat + duration));
    const snappedDuration = snappedEnd - snappedStart;
    const notes = this.getCurrentChartNotes();

    // Remove any existing notes in the freeze range
    for (let i = notes.length - 1; i >= 0; i--) {
      const note = notes[i];
      if (note.column === this.cursorColumn && note.beat >= snappedStart && note.beat <= snappedEnd) {
        this.chartRenderer.killNote(note);
        notes.splice(i, 1);
      }
    }

    const newNote = {
      type: type,
      beat: snappedStart,
      sec: this.chartRenderer.beatToSec(snappedStart),
      column: column,
      beatLength: snappedDuration,
      secLength: this.chartRenderer.beatToSec(snappedEnd) - this.chartRenderer.beatToSec(snappedStart),
      beatEnd: snappedEnd,
      secEnd: this.chartRenderer.beatToSec(snappedEnd)
    };
    notes.push(newNote);
    
    if (!quick) {
      this.previewNote(newNote);
      this.playExplosionEffect(column);
    }
    
    Account.stats.totalPlacedFreezes ++;

    if (!quick) {
      this.sortNotes();
      this.refreshMetronome();
      this.updateInfoText();
    }
  }

  /**
   * Sorts the current difficulty's notes by beat position.
   */
  sortNotes() {
    const diff = this.song.chart.difficulties[this.currentDifficultyIndex];
    const notes = this.song.chart.notes[diff.type + diff.rating];
    if (notes) {
      notes.sort((a, b) => a.beat - b.beat);
    }
  }
  
  /**
   * Re-synchronizes the metronome with the current chart notes.
   */
  refreshMetronome() {
    this.metronome.initializeNotes();
  }

  /**
   * Places a mine note at the given column and beat.
   * @param {number} column - Column (0 to 3) for the mine.
   * @param {number} beat - Beat position for the mine.
   * @param {boolean} replace - Replace an existing note at the same spot.
   * @param {boolean} quick - Skip preview effects and sort/refresh work.
   */
  placeMine(column, beat, replace, quick) {
    if (this.isPlaying) return;
    
    this.placeNote(column, beat, replace, true, quick);

    Account.stats.totalPlacedMines ++;
  }

  /**
   * Places a quick one-beat hold at the cursor position.
   */
  placeQuickHold() {
    this.placeFreeze(this.cursorColumn, this.cursorBeat, 1, "2");
  }
  
  /**
   * Handles left-button selection and right-button placement drags.
   * @param {string} button - Button name ('left' or 'right').
   * @param {number} x - Pointer X position.
   * @param {number} y - Pointer Y position.
   */
  onMouseDown(button, x, y) {
    if (this.isEditorInputBlocked() || this.currentScreen !== "chartEdit") return;
    
    const column = this.getColumnAtPosition(x);
    if (column === -1) return;
    
    const beat = this.getSnappedBeat(this.getBeatAtPosition(y));
    const note = this.getNoteAt(column, beat);
    
    if (button === 'left') {
      // Start selection drag
      this.mouseSelectStart = { x, y, column, beat };
      this.mouseSelectRect = null;
      
      if (note) {
        if (!this.selectedNotes.includes(note)) {
          this.selectedNotes = [note];
        }
      } else {
        this.selectedNotes = [];
      }
      this.updateInfoText();
    } else if (button === 'right') {
      // Start placement drag
      this.mousePlaceStart = { column, beat };
      
      if (note) {
        this.deleteNoteAt(column, beat);
        this.mousePlaceStart = null;
      }
    }
  }
  
  /**
   * Updates active selection rectangles and freeze drags while the mouse moves.
   * @param {number} x - Pointer X position.
   * @param {number} y - Pointer Y position.
   */
  onMouseMove(x, y) {
    if (this.isEditorInputBlocked() || this.currentScreen !== "chartEdit") return;
    
    // Handle rectangular selection (left drag)
    if (mouse.pressed.left && this.mouseSelectStart && !this.mouseSelectRect) {
      const dx = Math.abs(x - this.mouseSelectStart.x);
      const dy = Math.abs(y - this.mouseSelectStart.y);
      if (dx > 5 || dy > 5) {
        this.mouseSelectRect = true;
        this.areaSelectStart = {
          beat: this.mouseSelectStart.beat,
          column: this.mouseSelectStart.column
        };
      }
    }
    
    // Update rectangular selection area
    if (this.mouseSelectRect && mouse.pressed.left) {
      const endBeat = this.getSnappedBeat(this.getBeatAtPosition(y));
      const endColumn = this.getColumnAtPosition(x);
      if (endColumn !== -1) {
        this.cursorBeat = endBeat;
        this.cursorColumn = endColumn;
        this.updateSelectionRect();
      }
    }
    
    // Handle freeze placement (right drag)
    if (mouse.pressed.right && this.mousePlaceStart && !this.mousePlaceFreeze) {
      const dy = Math.abs(y - this.getYFromBeat(this.mousePlaceStart.beat));
      if (dy > 10) {
        this.mousePlaceFreeze = true;
      }
    }
  }
  
  /**
   * Completes selection or note placement when a mouse button is released.
   * @param {string} button - Button name ('left' or 'right').
   * @param {number} x - Pointer X position.
   * @param {number} y - Pointer Y position.
   */
  onMouseUp(button, x, y) {
    if (this.isEditorInputBlocked() || this.currentScreen !== "chartEdit") return;
    
    if (button === 'left') {
      if (this.mouseSelectRect) {
        // Complete rectangular selection
        this.endAreaSelection();
      }
      this.mouseSelectStart = null;
      this.mouseSelectRect = false;
      
    } else if (button === 'right') {
      if (this.mousePlaceFreeze && this.mousePlaceStart) {
        // Place freeze note
        const endBeat = this.getSnappedBeat(this.getBeatAtPosition(y));
        const startBeat = this.mousePlaceStart.beat;
        const duration = Math.abs(endBeat - startBeat);
        if (duration > 0.01) {
          this.placeFreeze(this.mousePlaceStart.column, Math.min(startBeat, endBeat), duration, "2", true);
        }
      } else if (this.mousePlaceStart && !this.mousePlaceFreeze) {
        // Place regular note
        this.placeNote(this.mousePlaceStart.column, this.mousePlaceStart.beat, false, false, true);
      }
      
      this.mousePlaceStart = null;
      this.mousePlaceFreeze = false;
    }
  }
  
  /**
   * Seeks the cursor in beat units when the mouse wheel is used.
   * @param {string} direction - Wheel direction ('up' or 'down').
   */
  onMouseWheel(direction) {
    if (this.isEditorInputBlocked() || this.currentScreen !== "chartEdit") return;
    
    if (direction === 'up') {
      this.moveCursor(0, -this.getDivisionSize() * 4);
    } else if (direction === 'down') {
      this.moveCursor(0, this.getDivisionSize() * 4);
    }
  }
    
  /**
   * Returns the note at a given column and beat, if one exists.
   * @param {number} column - Column to inspect (0 to 3).
   * @param {number} beat - Exact beat position to match.
   * @returns {Object|undefined} The matching note, if present.
   */
  getNoteAt(column, beat) {
    const notes = this.getCurrentChartNotes();
    const exactNote = notes.find(n => n.column === column && Math.abs(n.beat - beat) < 0.001);
    return exactNote || this.findNearbyOffGridEvent(notes, n => n.column === column, beat);
  }
  
  /**
   * Deletes the note at a given column and beat, if one exists.
   * @param {number} column - Column to inspect (0 to 3).
   * @param {number} beat - Beat position to match.
   */
  deleteNoteAt(column, beat) {
    const notes = this.getCurrentChartNotes();
    const note = this.getNoteAt(column, beat);
    if (note) {
      this.chartRenderer.killNote(note);
      notes.splice(notes.indexOf(note), 1);
      this.updateInfoText();
    }
    this.refreshMetronome();
  }
  
  /**
   * Returns the note column under a given screen X position, or -1.
   * @param {number} x - Screen X position to test.
   * @returns {number} Column index (0 to 3), or -1 when outside the grid.
   */
  getColumnAtPosition(x) {
    const leftOffset = this.chartRenderer.calculateLeftOffset();
    const colWidth = this.chartRenderer.COLUMN_SIZE + this.chartRenderer.COLUMN_SEPARATION;
    const colHitWidth = this.chartRenderer.COLUMN_SIZE;
    
    for (let col = 0; col < 4; col++) {
      const colX = leftOffset + (col * colWidth);
      if (x >= colX && x <= colX + colHitWidth) {
        return col;
      }
    }
    return -1;
  }
  
  /**
   * Converts a screen Y position into a beat position on the chart.
   * @param {number} y - Screen Y position to test.
   * @returns {number} Beat position under the pointer.
   */
  getBeatAtPosition(y) {
    const { now, beat } = this.getCurrentTime();
    const yPos = y;
    
    // Convert screen Y to beat using renderer's position calculation
    // This is the inverse of getYPos
    if (this.chartRenderer.speedMod === "C-MOD") {
      const deltaY = this.chartRenderer.JUDGE_LINE - yPos;
      const deltaSec = deltaY / (this.chartRenderer.COLUMN_SIZE * this.chartRenderer.VERTICAL_SEPARATION * this.chartRenderer.noteSpeedMultiplier);
      const targetSec = now + deltaSec;
      return this.chartRenderer.secToBeat(targetSec);
    } else {
      const deltaY = this.chartRenderer.JUDGE_LINE - yPos;
      const deltaBeat = deltaY / (this.chartRenderer.COLUMN_SIZE * this.chartRenderer.VERTICAL_SEPARATION * this.chartRenderer.noteSpeedMultiplier);
      return beat + deltaBeat;
    }
  }
  
  /**
   * Converts a target beat into its screen Y position.
   * @param {number} targetBeat - Beat to convert.
   * @returns {number} Screen Y position of the beat.
   */
  getYFromBeat(targetBeat) {
    const { now, beat } = this.getCurrentTime();
    return this.chartRenderer.getYPos(now, beat, targetBeat);
  }

  /**
   * Steps the snap division up or down through the supported denominators.
   * @param {number} direction - Direction to step (-1 or 1).
   */
  changeSnapDivision(direction) {
    const currentIndex = this.divisions.indexOf(this.snapDivision);
    let newIndex = currentIndex + direction;

    if (newIndex < 0) newIndex = this.divisions.length - 1;
    if (newIndex >= this.divisions.length) newIndex = 0;

    this.snapDivision = this.divisions[newIndex];
    this.updateInfoText();
  }
  
  /**
   * Returns the user's audio offset in seconds.
   * @returns {number} Offset in seconds.
   */
  getAudioOffset() {
    return (Account.settings.userOffset || 0) / 1000;
  }

  /**
   * Opens a contextual edit menu for the current selection or cursor position.
   */
  showContextMenu() {
    if (this.isPlaying || this.menuVisible) return;
  
    this.menuVisible = true;
  
    const contextMenu = new CarouselMenu(0, 48, 80, 56, {
      bgcolor: "#34495e",
      fgcolor: "#ffffff",
      align: "left",
      animate: true,
      inactiveAlpha: 0.6,
      activeAlpha: 1
    });
    game.onMenuIn && game.onMenuIn.dispatch('editorContext', contextMenu);
  
    if (this.selectedNotes.length === 0) {
      contextMenu.addItem("(Place Mine|Colocar Mina)", () => this.placeMine(this.cursorColumn, this.cursorBeat));
      contextMenu.addItem("(Place Quick Hold|Colocar Hold Rápido)", () => this.placeQuickHold());
  
      if (this.clipboard.length) {
        contextMenu.addItem("(Paste Notes|Pegar Notas)", () => this.pasteNotes());
        contextMenu.addItem("(Clear Clipboard|Limpiar Portapapeles)", () => this.clearClipboard());
      }
  
      if (!this.getBPMChange()) {
        contextMenu.addItem("(Add BPM Change|Agregar Cambio de BPM)", () => this.addBPMChange());
      } else {
        contextMenu.addItem("(Edit BPM Value|Editar Valor de BPM)", () => this.editBPMChange());
        if (this.cursorBeat > 0) {
          contextMenu.addItem("(Remove BPM Change|Eliminar Cambio de BPM)", () => this.removeBPMChange());
        }
      }
  
      if (this.cursorBeat > 0) {
        if (!this.getStop()) {
          contextMenu.addItem("(Add Stop|Agregar Stop)", () => this.addStop());
        } else {
          contextMenu.addItem("(Edit Stop Duration|Editar Duración del Stop)", () => this.editStop());
          contextMenu.addItem("(Remove Stop|Eliminar Stop)", () => this.removeStop());
        }
      }
  
      if (!this.getBGChange()) {
        contextMenu.addItem("(Add BG Change|Agregar Cambio de Fondo)", () => this.addBGChange());
        contextMenu.addItem("(Add -nosongbg-|Agregar -nosongbg-)", () => this.addNoSongBgChange());
      } else {
        contextMenu.addItem("(Edit BG Change|Editar Cambio de Fondo)", () => this.editBGChange());
        contextMenu.addItem("(Remove BG Change|Eliminar Cambio de Fondo)", () => this.removeBGChange());
      }

      contextMenu.addItem(__("(Generate Steps|Generar pasos)"), () => this.showStepGeneratorConfig());

      if (!this.getMarker()) {
        contextMenu.addItem(__("(Add Marker|Añadir marcador)"), () => this.addMarker());
      } else {
        contextMenu.addItem(__("(Remove Marker|Eliminar marcador)"), () => this.removeMarker());
      }
      
      contextMenu.addItem("Detect BPM||Detectar BPM", () => this.detectBPM());
      contextMenu.addItem(__("(Markers|Marcadores)"), () => this.openMarkerList());
    } else if (this.selectedNotes.length === 1) {
      const note = this.selectedNotes[0];
      contextMenu.addItem("(Unselect|Deseleccionar)", () => (this.selectedNotes = []));
      
      contextMenu.addItem("(Copy Note|Copiar Nota)", () => this.copyNotes([ note ]));
      
      if (this.clipboard.length) {
        contextMenu.addItem("(Paste Notes|Pegar Notas)", () => this.pasteNotes());
        contextMenu.addItem("(Clear Clipboard|Limpiar Portapapeles)", () => this.clearClipboard());
      }
      
      if (note.type === "1") {
        contextMenu.addItem("(Turn Into Mine|Convertir en Mina)", () => this.convertNoteType("M"));
      } else if (note.type === "M") {
        contextMenu.addItem("(Turn Into Note|Convertir en Nota)", () => this.convertNoteType("1"));
      } else if (note.type === "2" || note.type === "4") {
        contextMenu.addItem("(Turn Into Roll|Convertir en Roll)", () => this.convertFreezeType("4"));
        contextMenu.addItem("(Turn Into Hold|Convertir en Hold)", () => this.convertFreezeType("2"));
      }
  
      contextMenu.addItem("(Align To Beat Division|Alinear a División de Beat)", () => this.alignToBeatDivision());
      contextMenu.addItem("(Delete|Eliminar)", () => this.deleteSelectedNotes());
    } else {
      contextMenu.addItem("(Unselect All|Deseleccionar Todo)", () => (this.selectedNotes = []));
  
      const allNotes = this.selectedNotes.every(n => n.type === "1" || n.type === "M");
      const allFreezes = this.selectedNotes.every(n => n.type === "2" || n.type === "4");
  
      contextMenu.addItem("(Copy Notes|Copiar Notas)", () => this.copyNotes(this.selectedNotes));
  
      if (this.clipboard.length) {
        contextMenu.addItem("(Paste Notes|Pegar Notas)", () => this.pasteNotes());
        contextMenu.addItem("(Clear Clipboard|Limpiar Portapapeles)", () => this.clearClipboard());
      }
      
      contextMenu.addItem("(Mirror Notes|Espejo de Notas)", () => this.mirrorNotes());
  
      if (allNotes) {
        contextMenu.addItem("(Turn All Into Mines|Convertir Todo en Minas)", () => this.convertNotesType("M"));
        contextMenu.addItem("(Turn All Into Notes|Convertir Todo en Notas)", () => this.convertNotesType("1"));
      } else if (allFreezes) {
        contextMenu.addItem("(Turn All Into Rolls|Convertir Todo en Rolls)", () => this.convertFreezesType("4"));
        contextMenu.addItem("(Turn All Into Holds|Convertir Todo en Holds)", () => this.convertFreezesType("2"));
      }
  
      contextMenu.addItem("(Align All To Beat Division|Alinear Todo a División de Beat)", () => this.alignAllToBeatDivision());
      contextMenu.addItem("(Delete All|Eliminar Todo)", () => this.deleteSelectedNotes());
    }
  
    contextMenu.addItem("(Save And Exit|Guardar y Salir)", () => this.saveAndExit());
  
    contextMenu.onConfirm.add(() => {
      contextMenu.destroy();
      this.menuVisible = false;
    });
  
    contextMenu.onCancel.add(() => {
      contextMenu.destroy();
      this.menuVisible = false;
    });
  }
  
  /**
   * Stores notes into the clipboard for later pasting.
   * @param {Array} [notes] - Notes to copy.
   */
  copyNotes(notes = []) {
    if (notes.length) {
      this.clipboard = notes;
      notifications.show(__(`(Copied|Copiadas) ${notes.length} (notes|notas)`));
      if (this.refreshMenuBar) this.refreshMenuBar();
    }
  }
  
  /**
   * Pastes the clipboard notes relative to the current cursor beat.
   */
  pasteNotes() {
    if (this.clipboard.length) {
      const firstBeat = this.clipboard[0].beat;
      const difference = this.cursorBeat - firstBeat;
      
      this.clipboard.forEach(note => {
        const newBeat = Math.max(0, note.beat + difference);
        
        switch (note.type) {
          case "1":
            this.placeNote(note.column, newBeat, true, false, true);
            break;
          case "2":
          case "4":
            this.placeFreeze(note.column, newBeat, note.beatLength, note.type, true);
            break;
          case "M":
            this.placeMine(note.column, newBeat, true, true);
            break;
        }
      });
      
      this.sortNotes();
      this.refreshMetronome();
      this.updateInfoText();
    }
  }
  
  /**
   * Clears the copying clipboard.
   */
  clearClipboard() {
    this.clipboard = [];
  }
  
  /**
   * Records an undo snapshot of the song and loaded files into the story.
   */
  recordStoryEntry() {
    this.story.push({
      ...this.song,
      files: this.files
    });
  }
  
  /**
   * Mirrors the selected notes horizontally across the note columns.
   */
  mirrorNotes() {
    this.selectedNotes.forEach(note => {
      note.column = 3 - note.column;
    });
    this.refreshSelectedNotes();
  }
  
  /**
   * Recalculates all note and timing sec values after BPM or stop changes.
   */
  rearrangeNotes() {
    const bpmChanges = this.song.chart.bpmChanges;
    const stops = this.song.chart.stops;
    
    // Sort BPM changes and stops by beat
    bpmChanges.sort((a, b) => a.beat - b.beat);
    stops.sort((a, b) => a.beat - b.beat);
    
    // Ensure first BPM change starts at beat 0
    if (bpmChanges.length === 0 || bpmChanges[0].beat !== 0) {
      bpmChanges.unshift({ beat: 0, bpm: 120, sec: 0 });
    }
    
    // Recalculate sec for each BPM change using chartRenderer
    bpmChanges[0].sec = 0;
    for (let i = 1; i < bpmChanges.length; i++) {
      bpmChanges[i].sec = this.chartRenderer.beatToSec(bpmChanges[i].beat);
    }
    
    // Recalculate sec for stops
    for (const stop of stops) {
      stop.sec = this.chartRenderer.beatToSec(stop.beat);
    }
    
    // Update all notes in all difficulties
    for (const difficulty of this.song.chart.difficulties) {
      const key = difficulty.type + difficulty.rating;
      const notes = this.song.chart.notes[key];
      if (!notes) continue;
      
      for (const note of notes) {
        note.sec = this.chartRenderer.beatToSec(note.beat);
        
        if (note.type === "2" || note.type === "4") {
          if (note.beatEnd !== undefined) {
            note.secEnd = this.chartRenderer.beatToSec(note.beatEnd);
            note.secLength = note.secEnd - note.sec;
          } else if (note.beatLength !== undefined) {
            note.beatEnd = note.beat + note.beatLength;
            note.secEnd = this.chartRenderer.beatToSec(note.beatEnd);
            note.secLength = note.secEnd - note.sec;
          }
        }
      }
    }
    
    // Update chart renderer's bpmChanges and stops
    this.chartRenderer.bpmChanges = bpmChanges;
    this.chartRenderer.stops = stops;
    
    this.updateInfoText();
  }

  /**
   * Converts the currently selected notes to a new note type.
   * @param {string} newType - New note type to apply.
   */
  convertNoteType(newType) {
    if (this.selectedNotes.length === 1) {
      this.selectedNotes[0].type = newType;
      this.refreshSelectedNotes();
    }
  }

  /**
   * Converts all selected notes at once to the new note type.
   * @param {string} newType - New note type to apply.
   */
  convertNotesType(newType) {
    this.selectedNotes.forEach(note => {
      note.type = newType;
    });
    this.refreshSelectedNotes();
  }

  /**
   * Converts the selected freeze note to a different hold or roll type.
   * @param {string} newType - New freeze type ('2' or '4').
   */
  convertFreezeType(newType) {
    if (this.selectedNotes.length === 1 && (this.selectedNotes[0].type === "2" || this.selectedNotes[0].type === "4")) {
      this.selectedNotes[0].type = newType;
      this.refreshSelectedNotes();
    }
  }

  /**
   * Converts all selected freezes to a different hold or roll type.
   * @param {string} newType - New freeze type ('2' or '4').
   */
  convertFreezesType(newType) {
    this.selectedNotes.forEach(note => {
      if (note.type === "2" || note.type === "4") {
        note.type = newType;
      }
    });
    this.refreshSelectedNotes();
  }

  /**
   * Snaps a note, including both freeze endpoints, to the current grid.
   * @param {Object} note - Note to snap in place.
   */
  snapNoteToGrid(note) {
    if (!note) return;
    const startBeat = this.getSnappedBeat(note.beat);
    let endBeat = startBeat;

    if (note.type === "2" || note.type === "4") {
      const rawEnd = note.beatEnd !== undefined ? note.beatEnd : (note.beatLength !== undefined ? note.beat + note.beatLength : startBeat);
      endBeat = Math.max(startBeat, this.getSnappedBeat(rawEnd));
    }

    note.beat = startBeat;
    note.sec = this.chartRenderer.beatToSec(startBeat);

    if (note.type === "2" || note.type === "4") {
      note.beatEnd = endBeat;
      note.beatLength = endBeat - startBeat;
      note.secEnd = this.chartRenderer.beatToSec(endBeat);
      note.secLength = note.secEnd - note.sec;
    }
  }

  /**
   * Snaps the currently selected notes to the grid division.
   */
  alignToBeatDivision() {
    if (this.selectedNotes.length === 1) {
      this.snapNoteToGrid(this.selectedNotes[0]);
      this.refreshSelectedNotes();
      this.refreshMetronome();
      this.sortNotes();
    }
  }

  /**
   * Snaps all selected notes to the grid division.
   */
  alignAllToBeatDivision() {
    this.selectedNotes.forEach(note => this.snapNoteToGrid(note));
    this.refreshSelectedNotes();
    this.refreshMetronome();
    this.sortNotes();
  }
  
  /**
   * Rebuilds the selected notes array and previews the resulting selection.
   */
  refreshSelectedNotes() {
    this.selectedNotes.forEach(note => this.chartRenderer.killNote(note)); // the renderer will automatically recreate the note visuals
    if (this.refreshMenuBar) this.refreshMenuBar();
  }
  
  /**
   * Removes all selected notes from the current chart.
   */
  deleteSelectedNotes() {
    const diff = this.song.chart.difficulties[this.currentDifficultyIndex];
    const notes = this.song.chart.notes[diff.type + diff.rating] || [];

    this.selectedNotes.forEach(note => {
      const index = notes.indexOf(note);
      this.chartRenderer.killNote(note);
      if (index > -1) {
        notes.splice(index, 1);
      }
    });

    this.selectedNotes = [];
    
    this.refreshMetronome();
    this.updateInfoText();
    if (this.refreshMenuBar) this.refreshMenuBar();
  }

  /**
   * Returns the note array for the currently edited difficulty.
   * @returns {Array} Notes of the current difficulty, or an empty array.
   */
  getCurrentChartNotes() {
    const diff = this.song.chart.difficulties[this.currentDifficultyIndex];
    
    if (!diff) return [];
    
    return this.song.chart.notes[diff.type + diff.rating] || [];
  }

  /**
   * Builds the formatted song information summary shown on the home screen.
   * @returns {string} Localized song info text.
   */
  getSongInfoText() {
    const chart = this.song.chart;
    let totalNotes = 0;
    chart.difficulties.forEach(diff => {
      const notes = chart.notes[diff.type + diff.rating];
      if (notes) totalNotes += notes.length;
    });
  
    return __(
`(Title|Título): ${chart.title || "< (empty|vacío) >"}
(Subtitle|Subtítulo): ${chart.subtitle || "< (empty|vacío) >"}
(Artist|Artista): ${chart.artist || "< (empty|vacío) >"}
(Genre|Género): ${chart.genre || "< (empty|vacío) >"}
(Credit|Crédito): ${chart.credit || "< (empty|vacío) >"}
  
(Difficulties|Dificultades): ${chart.difficulties.length}
(Total Notes|Total de Notas): ${totalNotes}
(Bpm Changes|Cambios de BPM): ${chart.bpmChanges.length}
(Stops|Stops): ${chart.stops.length}
(Bg Changes|Cambios de Fondo): ${chart.backgrounds.length}

(Offset|Offset): ${chart.offset}
(Sample Start|Inicio de Muestra): ${chart.sampleStart}
(Sample Length|Duración de Muestra): ${chart.sampleLength}`
    ).trim();
  }

  /**
   * Handles a file input selection event and forwards the first file.
   * @param {Event} event - File input change event.
   */
  handleFileSelect(event) {
    const file = event.target.files[0];
    if (file && this.currentFileCallback) {
      this.currentFileCallback(file);
    }
    this.fileInput.value = "";
  }
  
  /**
   * Imports songs from a folder of files, supporting .sm charts and zips.
   * @param {FileList|Array} files - Files selected by the user.
   */
  async processFiles(files) {
    try {
      const fileMap = {};
      for (let i = 0; i < files.length; i++) {
        fileMap[files[i].name.toLowerCase()] = files[i];
      }

      const packageFileNames = Object.keys(fileMap).filter(name => name.endsWith(".zip") || name.endsWith(".pmz"));
      const chartFileNames = SMFile.sortChartFileNames(Object.keys(fileMap).filter(name => SMFile.isChartFile(name)));

      if (packageFileNames.length > 0) {
        const zipFileName = packageFileNames[0];
        const zipFile = fileMap[zipFileName];
        this.importFromZip(zipFile);
        return;
      }

      if (chartFileNames.length === 0) {
        this.showFileMenu();
        notifications.show(__("No chart files found||El chart no tiene archivos"));
        return;
      }

      const chartFileName = chartFileNames[0];
      const content = await FileTools.readTextFile(fileMap[chartFileName.toLowerCase()]);

      const chart = await SMFile.parse(content, { files: fileMap, chartFileName }, SMFile.getChartFileExtension(chartFileName));
      chart.folderName = `Single_External_${chartFileName}`;
      chart.loaded = true;
      
      this.showLoadingScreen(__("Processing Files||Procesando Archivos"));
      
      // Load main files
      this.files.audio = await FileTools.urlToBase64(chart.audioUrl);
      this.files.banner = await FileTools.urlToBase64(chart.bannerUrl);
      this.files.background = await FileTools.urlToBase64(chart.backgroundUrl);
      this.files.lyrics = chart.lyricsContent;
      
      // Load BG change files
      if (chart.backgrounds) {
        for (const bg of chart.backgrounds) {
          if (bg.file != "" && bg.file != "-nosongbg-") {
            const file = fileMap[bg.file.toLowerCase()] || "";
            this.files.extra[bg.file] = file || "";
          }
        }
      }
      
      this.hideLoadingScreen();

      this.stopPlayback();
      this.abortPreview();
      if (this.bpmDetector) this.bpmDetector.clearCache();
      if (window._editorAudioSyncCache) { window._editorAudioSyncCache.key = null; window._editorAudioSyncCache.buffer = null; }
      this.audioBuffer = null;
      this.audio.src = chart.audioUrl || "";
      this.updateBanner(chart.bannerUrl);
      this.updateBackground(chart.backgroundUrl);
      this.refreshLyrics();

      this.song = { chart, difficultyIndex: 0 };
      this.padManiacsData = await PadManiacsJSON.loadFromFileMap(fileMap);
      this.song.chart.markers = this.padManiacsData.markers;
      if (this.chartRenderer) { this.chartRenderer.chart = this.song.chart; this.chartRenderer.markers = this.song.chart.markers; }
      await this.syncEditorAudio(chart.audioUrl);
      this.showHomeScreen();
    } catch (error) {
      console.error("Error loading song:", error);
      this.showFileMenu();
    }
  }

  /**
   * Loads an audio file into the song and stores it as a blob.
   * @param {File} file - Audio file to load.
   */
  async loadAudioFile(file) {
    try {
      this.stopPlayback();
      this.abortPreview();
      if (this.bpmDetector) this.bpmDetector.clearCache();
      if (window._editorAudioSyncCache) { window._editorAudioSyncCache.key = null; window._editorAudioSyncCache.buffer = null; }
      this.audioBuffer = null;
      const url = URL.createObjectURL(file);
      this.song.chart.audio = file.name;
      this.song.chart.audioUrl = url;
      
      this.showLoadingScreen(__("Processing Audio||Procesando Audio"));
      
      const reader = new FileReader();
      reader.onload = async () => {
        this.files.audio = FileTools.extractBase64(reader.result);
        this.audio.src = url;
        this.hideLoadingScreen();
        await this.syncEditorAudio(url);
        this.showHomeScreen();
      };
      reader.readAsDataURL(file);
    } catch (error) {
      console.error("Error loading audio:", error);
      this.hideLoadingScreen();
      this.showHomeScreen();
    }
  }

  /**
   * Loads a background image file into the song and stores it as a blob.
   * @param {File} file - Background image file to load.
   */
  async loadBackgroundFile(file) {
    try {
      const url = URL.createObjectURL(file);
      this.song.chart.background = file.name;
      this.song.chart.backgroundUrl = url;

      this.showLoadingScreen(__("Processing Background||Procesando Fondo"));
      
      const reader = new FileReader();
      reader.onload = () => {
        this.files.background = FileTools.extractBase64(reader.result);
        this.updateBackground(url);
        this.hideLoadingScreen();
        this.showHomeScreen();
      };
      reader.readAsDataURL(file);
    } catch (error) {
      console.error("Error loading background:", error);
      this.showHomeScreen();
    }
  }

  /**
   * Loads a banner image file into the song and stores it as a blob.
   * @param {File} file - Banner image file to load.
   */
  async loadBannerFile(file) {
    try {
      const url = URL.createObjectURL(file);
      this.song.chart.banner = file.name;
      this.song.chart.bannerUrl = url;
      
      this.showLoadingScreen(__("Processing Banner||Procesando Banner"));
      
      this.updateBanner(url);
      
      const reader = new FileReader();
      reader.onload = () => {
        this.files.banner = FileTools.extractBase64(reader.result);
        this.hideLoadingScreen();
        this.showHomeScreen();
      };
      reader.readAsDataURL(file);
    } catch (error) {
      console.error("Error loading banner:", error);
      this.showHomeScreen();
    }
  }
  
  /**
   * Loads a lyrics file into the song and stores it as a blob.
   * @param {File} file - Lyrics file to load.
   */
  async loadLyricsFile(file) {
    try {
      this.showLoadingScreen(__("Processing Lyrics||Procesando Letras"));
      
      const reader = new FileReader();
      reader.onload = () => {
        this.song.chart.lyrics = file.name;
        this.song.chart.lyricsContent = reader.result;
        this.files.lyrics = reader.result;
        this.refreshLyrics();
        this.hideLoadingScreen();
        this.showHomeScreen();
      };
      reader.readAsText(file);
    } catch (error) {
      console.error("Error loading banner:", error);
      this.showHomeScreen();
    }
  }

  /**
   * Imports a .pmz/.zip package containing a StepMania song.
   * @param {File} file - Zip file to import.
   */
  async importFromZip(file) {
    const JSZip = window.JSZip;
    if (!JSZip) {
      this.showHomeScreen();
      throw new Error("JSZip library not loaded");
    }
    
    if (!file) {
      this.showHomeScreen();
      throw new Error("Undefined .zip file");
    }
    
    const zip = new JSZip();
    const zipContent = await zip.loadAsync(file);

    // Import the project
    await this.importStepManiaSong(zipContent);
    
    this.hideLoadingScreen();
    this.showHomeScreen();
    
    Account.stats.totalImportedSongs ++;
  }

  /**
   * Parses the .sm chart from a zip and loads all referenced media.
   * @param {Object} zipContent - Unzipped song package data.
   */
  async importStepManiaSong(zipContent) {
    const chartEntries = [];
    zipContent.forEach((relativePath, file) => {
      if (!file.dir && SMFile.isChartFile(relativePath)) {
        chartEntries.push({ relativePath, file });
      }
    });

    const sortedChartNames = SMFile.sortChartFileNames(chartEntries.map(entry => entry.relativePath));
    if (sortedChartNames.length === 0) {
      throw new Error("No supported chart file found in ZIP");
    }

    const chartFilename = sortedChartNames[0];
    const chartFile = chartEntries.find(entry => entry.relativePath === chartFilename).file;
    const smContent = await chartFile.async("text");
    const basePath = chartFilename.split("/").slice(0, -1).join("/");
    const zipFileNames = [];
    zipContent.forEach((relativePath, file) => {
      if (!file.dir && relativePath.split("/").slice(0, -1).join("/") === basePath) {
        zipFileNames.push(relativePath.split("/").pop());
      }
    });
    const findCompanionEntry = (filename) => {
      let fileEntry = zipContent.file(filename);
      if (!fileEntry && basePath) fileEntry = zipContent.file(basePath + "/" + filename);
      if (fileEntry) return fileEntry;
      const targetBase = filename.toLowerCase().split("/").pop();
      let found = null;
      zipContent.forEach((relativePath, file) => {
        if (found || file.dir) return;
        if (relativePath.toLowerCase().split("/").pop() === targetBase) found = file;
      });
      return found;
    };
    const loadCompanionText = async filename => {
      const fileEntry = findCompanionEntry(filename);
      return fileEntry ? await fileEntry.async("text") : null;
    };
    const chart = await SMFile.parse(smContent, {
      baseUrl: basePath,
      chartFileName: chartFilename,
      fileNames: zipFileNames,
      loadText: loadCompanionText
    }, SMFile.getChartFileExtension(chartFilename));

    this.song = { chart, difficultyIndex: 0 };
    this.files = {
      audio: null,
      background: null,
      banner: null,
      lyrics: null,
      extra: {}
    };

    this.padManiacsData = await PadManiacsJSON.loadFromZip(zipContent);
    this.song.chart.markers = this.padManiacsData.markers;

    // Helper function to find and load file from ZIP
    const loadFileFromZip = async (filename, targetProp) => {
      if (!filename) return null;

      // Try to find the file in ZIP
      let fileEntry = zipContent.file(filename);

      // If not found, try with relative path
      if (!fileEntry && basePath) {
        fileEntry = zipContent.file(basePath + "/" + filename);
      }

      // If still not found, search case-insensitive
      if (!fileEntry) {
        zipContent.forEach((relativePath, file) => {
          if (relativePath.toLowerCase().includes(filename.toLowerCase())) {
            fileEntry = file;
          }
        });
      }

      if (fileEntry) {
        this.showLoadingScreen(__(`Loading ${targetProp} file||Cargando archivo "${targetProp}"`));
        
        const blob = await fileEntry.async("blob");

        // Create object URL for immediate use
        const objectUrl = URL.createObjectURL(blob);

        if (targetProp === "audio") {
          this.song.chart.audio = filename;
          this.song.chart.audioUrl = objectUrl;
          this.files.audio = await FileTools.urlToBase64(objectUrl);
          this.audio.src = objectUrl;
        } else if (targetProp === "background") {
          this.song.chart.background = filename;
          this.song.chart.backgroundUrl = objectUrl;
          this.files.background = FileTools.urlToBase64(objectUrl);
          this.updateBackground(objectUrl);
        } else if (targetProp === "banner") {
          this.song.chart.banner = filename;
          this.song.chart.bannerUrl = objectUrl;
          this.files.banner = FileTools.urlToBase64(objectUrl);
          this.updateBanner(objectUrl);
        } else if (targetProp === "lyrics") {
          this.files.lyrics = await fileEntry.async("text");
          this.song.chart.lyrics = filename;
          this.song.chart.lyricsContent = this.files.lyrics;
          this.refreshLyrics();
        } else if (targetProp === "extra") {
          this.files.extra[filename] = FileTools.urlToBase64(objectUrl);
        }

        return objectUrl;
      }

      return null;
    };
    
    this.stopPlayback();
    this.abortPreview();
    if (this.bpmDetector) this.bpmDetector.clearCache();
    if (window._editorAudioSyncCache) { window._editorAudioSyncCache.key = null; window._editorAudioSyncCache.buffer = null; }
    this.audioBuffer = null;
    this.audio.src = "";

    // Load main files
    await loadFileFromZip(this.song.chart.audio, "audio");
    await loadFileFromZip(this.song.chart.background, "background");
    await loadFileFromZip(this.song.chart.banner, "banner");
    await loadFileFromZip(this.song.chart.lyrics, "lyrics");

    // Load BG change files
    if (this.song.chart.backgrounds) {
      for (const bg of this.song.chart.backgrounds) {
        if (bg.file != "" && bg.file != "-nosongbg-") {
          bg.url = await loadFileFromZip(bg.file, "extra");
        }
      }
    }

    if (this.song.chart.audioUrl) {
      await this.syncEditorAudio(this.song.chart.audioUrl);
    } else {
      this.hideLoadingScreen();
    }

    notifications.show(__("StepMania song imported!||Canción importada"));
  }

  /**
   * Imports a standalone .sm chart file and loads its referenced media.
   * @param {File} file - .sm file to import.
   */
  async importSMFile(file) {
    const content = await FileTools.readTextFile(file);
    const chart = await SMFile.parse(content, { baseUrl: "", chartFileName: file.name }, SMFile.getChartFileExtension(file.name));

    this.stopPlayback();
    this.abortPreview();
    if (this.bpmDetector) this.bpmDetector.clearCache();
    if (window._editorAudioSyncCache) { window._editorAudioSyncCache.key = null; window._editorAudioSyncCache.buffer = null; }

    this.song = { chart, difficulties: 0 };

    this.files = {
      audio: null,
      background: null,
      banner: null,
      extra: {}
    };

    this.padManiacsData = PadManiacsJSON.createEmpty();
    this.song.chart.markers = this.padManiacsData.markers;
    
    this.audioBuffer = null;
    this.updateBackground();
    this.updateBanner();
    this.refreshLyrics();
    this.audio.src = "";
    
    notifications.show(__("SM file imported! Load audio/background files manually.||¡Archivo .SM importado! Carga el audio e imágenes manualmente"));
  }

  /**
   * Exports the current song as a StepMania .sm package in a zip file.
   */
  async exportSong() {
    try {
      this.showLoadingScreen(__("Exporting song||Exportando canción"));
  
      // Asegurar que los archivos estén cargados antes de exportar
      await this.ensureFilesLoaded();
  
      // Prepare song data
      const songData = await FileTools.prepareSongForExport(this.song, this.files);
  
      // Generate SM content
      const smContent = SMFile.generateSM(songData);
  
      // Create ZIP file
      const JSZip = window.JSZip;
      if (!JSZip) {
        throw new Error("JSZip library not loaded");
      }
  
      const zip = new JSZip();
  
      // Add SM file
      const smFilename = `${songData.title || "song"}.sm`;
      zip.file(smFilename, smContent);
  
      // Add resources
      await this.addSongResourcesToZip(songData, zip);

      // Add PadManiacs sidecar data (markers, etc.)
      if (this.padManiacsData && Array.isArray(this.padManiacsData.markers)) {
        zip.file(PadManiacsJSON.FILENAME, PadManiacsJSON.stringify(this.padManiacsData));
      }
  
      // Generate ZIP file
      const blob = await zip.generateAsync({ type: "blob" });
  
      // Save file
      const fileName = `${songData.title || "song"}.zip`;
      await this.saveFile(blob, fileName);
      
      // Update stats
      Account.stats.totalExportedSongs ++;
      
      const allNotes = [];
      for (const diff of this.song.chart.difficulties) {
        const notes = this.song.chart.notes[diff.type + diff.rating] || [];
        allNotes.push(...notes);
      }
      const types = new Set(allNotes.map(n => n.type));
      if (types.has('1') && types.has('2') && types.has('3') && types.has('4') && types.has('M')) {
        Account.stats.usedAllNoteTypesInChart = true;
        saveAccount();
      }
  
      this.hideLoadingScreen();
      this.showHomeScreen();
      notifications.show(__("Song exported successfully!||¡Canción exportada!"));
    } catch (error) {
      console.error("Export failed:", error);
      this.hideLoadingScreen();
      this.showHomeScreen();
      notifications.show(__("Export failed!||Problema al exportar"), 2000, "error");
    }
  }

  /**
   * Sanitizes a file name for cross-platform export by replacing unsafe characters.
   * @param {string} name - Raw file name
   * @returns {string} Sanitized file name
   */
  sanitizeExportName(name) {
    let out = String(name || "").trim();
    out = out.replace(/[\\\/:*?"<>|]/g, "_").replace(/\s+/g, " ").trim();
    out = out.replace(/[. ]+$/g, "");
    return out;
  }

  /**
   * Derives a safe export base file name from the chart title or current date.
   * @returns {string} Sanitized base name
   */
  getExportBaseName() {
    const title = this.song && this.song.chart ? this.song.chart.title : "";
    const sanitized = this.sanitizeExportName(title);
    if (sanitized) return sanitized;
    const d = new Date();
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, "0");
    const dd = String(d.getDate()).padStart(2, "0");
    return `Untitled ${yyyy}-${mm}-${dd}`;
  }

  // isVideoFilename defined earlier in Editor for BG preview

  /**
   * Resolves or creates the editor output directory for exports.
   * @param {FileSystemTools} fileSystem - Filesystem helper used for directory access.
   * @returns {Promise<Object>} The output directory entry.
   */
  async getEditorOutputDir(fileSystem) {
    const dirPath = EXTERNAL_DIRECTORY + EDITOR_OUTPUT_DIRECTORY;
    try {
      return await fileSystem.getDirectory(dirPath);
    } catch (e) {
      const rootDir = await fileSystem.getDirectory("");
      let gameDir;
      try {
        gameDir = await fileSystem.getDirectory(EXTERNAL_DIRECTORY);
      } catch (e2) {
        gameDir = await fileSystem.createDirectory(rootDir, EXTERNAL_DIRECTORY);
      }
      return await fileSystem.createDirectory(gameDir, EDITOR_OUTPUT_DIRECTORY);
    }
  }

  /**
   * Creates a unique subdirectory name for an export inside the output directory.
   * @param {FileSystemTools} fileSystem - Filesystem helper used for directory access.
   * @param {Object} outputDir - Parent output directory entry.
   * @param {string} baseName - Desired base name for the subdirectory.
   * @returns {Promise<Object>} The newly created subdirectory entry.
   */
  async getUniqueExportSubdir(fileSystem, outputDir, baseName) {
    const safeBase = this.sanitizeExportName(baseName) || "Untitled";
    let candidate = safeBase;
    let i = 1;
    while (true) {
      try {
        await fileSystem.getDirectory(EXTERNAL_DIRECTORY + EDITOR_OUTPUT_DIRECTORY + "/" + candidate);
        i++;
        candidate = `${safeBase} (${i})`;
      } catch (e) {
        return await fileSystem.createDirectory(outputDir, candidate);
      }
    }
  }

  /**
   * Converts various media values into data suitable for saving.
   * @param {*} data - Blob, File, ArrayBuffer, URL or base64 string.
   * @returns {Promise<Blob|ArrayBuffer|string|null>} Savable representation of the data.
   */
  async toSavableData(data) {
    if (data == null) return null;
    if (data instanceof Blob || data instanceof File) return data;
    if (data instanceof ArrayBuffer) return data;
    if (data && typeof data === "object" && data._file) {
      try { return await data._file.arrayBuffer(); } catch (e) { return null; }
    }
    if (typeof data === "string") {
      if (data.startsWith("blob:") || data.startsWith("data:") || data.startsWith("http://") || data.startsWith("https://") || data.startsWith("file:") || data.startsWith("/")) {
        try { return await this.fetchFileAsBlob(data); } catch (e) {
          if (data.includes("base64,")) return data.split("base64,")[1];
          return data;
        }
      }
      if (data.includes("base64,")) return data.split("base64,")[1];
      return data;
    }
    return data;
  }

  /**
   * Saves loose export entries to the app output folder or browser downloads.
   * @param {Array<{filename:string, data:*}>} entries - Files to write.
   * @param {string} baseName - Base name used for the export.
   * @returns {Promise<boolean>} True when files were written.
   */
  async saveLooseFilesToFolder(entries, baseName) {
    if (!entries || !entries.length) {
      notifications.show(__("Nothing to export||Nada para exportar"), 2000, "error");
      return false;
    }
    if (CURRENT_ENVIRONMENT === ENVIRONMENT.CORDOVA || CURRENT_ENVIRONMENT === ENVIRONMENT.NWJS || CURRENT_ENVIRONMENT === ENVIRONMENT.PYWEBVIEW || CURRENT_ENVIRONMENT === ENVIRONMENT.NODE_FIREFOX) {
      const fileSystem = new FileSystemTools();
      const outputDir = await this.getEditorOutputDir(fileSystem);
      for (const entry of entries) {
        const savable = await this.toSavableData(entry.data);
        if (savable == null) continue;
        await fileSystem.saveFile(outputDir, savable, FileTools.appendAfterFileName(entry.filename, `_${Date.now()}`));
      }
      return true;
    }
    // WEB: trigger individual downloads
    for (const entry of entries) {
      const savable = await this.toSavableData(entry.data);
      if (savable == null) continue;
      let blob = savable;
      if (!(savable instanceof Blob)) {
        blob = new Blob([savable]);
      }
      await this.saveFile(blob, entry.filename);
    }
    return true;
  }

  /**
   * Exports only the chart .sm file without associated media.
   */
  async exportSmOnly() {
    try {
      this.showLoadingScreen(__("Exporting...||Exportando..."));
      const songData = await FileTools.prepareSongForExport(this.song, this.files);
      const smContent = SMFile.generateSM(songData);
      const smFilename = `${this.sanitizeExportName(songData.title) || "song"}.sm`;
      const ok = await this.saveLooseFilesToFolder([{ filename: smFilename, data: smContent }], this.getExportBaseName());
      this.hideLoadingScreen();
      this.showHomeScreen();
      if (ok) notifications.show(__("Song exported successfully!||¡Canción exportada!"));
    } catch (error) {
      console.error("Export failed:", error);
      this.hideLoadingScreen();
      this.showHomeScreen();
      notifications.show(__("Export failed!||Problema al exportar"), 2000, "error");
    }
  }

  /**
   * Exports only the song audio file.
   */
  async exportAudioOnly() {
    try {
      this.showLoadingScreen(__("Exporting...||Exportando..."));
      await this.ensureFilesLoaded();
      const chart = this.song && this.song.chart ? this.song.chart : {};
      const entries = [];
      if (this.files.audio) {
        entries.push({ filename: chart.audio, data: this.files.audio });
      } else if (chart.audio && chart.audioUrl) {
        entries.push({ filename: chart.audio, data: chart.audioUrl });
      }
      const ok = await this.saveLooseFilesToFolder(entries, this.getExportBaseName());
      this.hideLoadingScreen();
      this.showHomeScreen();
      if (ok && entries.length) notifications.show(__("Song exported successfully!||¡Canción exportada!"));
    } catch (error) {
      console.error("Export failed:", error);
      this.hideLoadingScreen();
      this.showHomeScreen();
      notifications.show(__("Export failed!||Problema al exportar"), 2000, "error");
    }
  }

  /**
   * Collects the chart's background and background-change entries for export.
   * @param {boolean} [videosOnly=false] - When true, keep only video backgrounds
   * @returns {Array<{filename:string, data:Object}>} Unique export entries
   */
  getBackgroundExportEntries(videosOnly) {
    const chart = this.song && this.song.chart ? this.song.chart : {};
    const entries = [];
    const seen = new Set();
    const add = (filename, data, isVideo) => {
      if (!filename || filename === "-nosongbg-") return;
      if (videosOnly && !isVideo) return;
      if (seen.has(filename)) return;
      seen.add(filename);
      entries.push({ filename, data });
    };

    if (chart.background) {
      const name = chart.background;
      const isVideo = this.isVideoFilename(name);
      if (!videosOnly || isVideo) {
        add(name, this.files.background || chart.backgroundUrl, isVideo);
      }
    }

    if (Array.isArray(chart.backgrounds)) {
      for (const bg of chart.backgrounds) {
        if (!bg || !bg.file || bg.file === "-nosongbg-") continue;
        const isVideo = bg.type === "video" || this.isVideoFilename(bg.file);
        if (videosOnly && !isVideo) continue;
        add(bg.file, this.files.extra[bg.file] || bg.url, isVideo);
      }
    }
    return entries;
  }

  /**
   * Exports all image and video backgrounds used by the song.
   */
  async exportBackgroundsOnly() {
    try {
      this.showLoadingScreen(__("Exporting...||Exportando..."));
      await this.ensureFilesLoaded();
      const entries = this.getBackgroundExportEntries(false);
      const ok = await this.saveLooseFilesToFolder(entries, this.getExportBaseName());
      this.hideLoadingScreen();
      this.showHomeScreen();
      if (ok && entries.length) notifications.show(__("Song exported successfully!||¡Canción exportada!"));
    } catch (error) {
      console.error("Export failed:", error);
      this.hideLoadingScreen();
      this.showHomeScreen();
      notifications.show(__("Export failed!||Problema al exportar"), 2000, "error");
    }
  }

  /**
   * Exports only the video backgrounds used by the song.
   */
  async exportVideosOnly() {
    try {
      this.showLoadingScreen(__("Exporting...||Exportando..."));
      await this.ensureFilesLoaded();
      const entries = this.getBackgroundExportEntries(true);
      const ok = await this.saveLooseFilesToFolder(entries, this.getExportBaseName());
      this.hideLoadingScreen();
      this.showHomeScreen();
      if (ok && entries.length) notifications.show(__("Song exported successfully!||¡Canción exportada!"));
    } catch (error) {
      console.error("Export failed:", error);
      this.hideLoadingScreen();
      this.showHomeScreen();
      notifications.show(__("Export failed!||Problema al exportar"), 2000, "error");
    }
  }
  
  /**
   * Ensures audio, background, banner, and lyrics files are loaded.
   */
  async ensureFilesLoaded() {
    // Verificar y cargar audio si no está cargado
    if (!this.files.audio && this.song.chart.audioUrl) {
      try {
        this.files.audio = await this.fetchFileAsBlob(this.song.chart.audioUrl);
      } catch (e) {
        console.warn("Could not load audio file:", e);
      }
    }
    
    // Verificar y cargar background si no está cargado
    if (!this.files.background && this.song.chart.backgroundUrl) {
      try {
        this.files.background = await this.fetchFileAsBlob(this.song.chart.backgroundUrl);
      } catch (e) {
        console.warn("Could not load background file:", e);
      }
    }
    
    // Verificar y cargar banner si no está cargado
    if (!this.files.banner && this.song.chart.bannerUrl) {
      try {
        this.files.banner = await this.fetchFileAsBlob(this.song.chart.bannerUrl);
      } catch (e) {
        console.warn("Could not load banner file:", e);
      }
    }
    
    // Verificar y cargar archivos extra (BG changes)
    if (this.song.chart.backgrounds) {
      for (const bg of this.song.chart.backgrounds) {
        if (bg.file && bg.file !== "-nosongbg-" && !this.files.extra[bg.file]) {
          try {
            if (bg.url) {
              this.files.extra[bg.file] = await this.fetchFileAsBlob(bg.url);
            }
          } catch (e) {
            console.warn(`Could not load background file: ${bg.file}`, e);
          }
        }
      }
    }
  }
  
  /**
   * Fetches a file at a URL as a Blob.
   * @param {string} url - File URL to fetch.
   * @returns {Promise<Blob>} The fetched file as a Blob.
   */
  async fetchFileAsBlob(url) {
    return await FileTools.fetchFileAsBlob(url);
  }

  /**
   * Adds the shared song media files to the export zip.
   * @param {Object} songData - Song data being exported.
   * @param {Object} zip - JSZip instance to add files to.
   */
  async addSongResourcesToZip(songData, zip) {
    // Add main files
    if (songData.audio && this.files.audio) {
      await this.addFileToZip(zip, songData.audio, this.files.audio);
    }
    
    if (songData.background && this.files.background) {
      await this.addFileToZip(zip, songData.background, this.files.background);
    }
    
    if (songData.banner && this.files.banner) {
      await this.addFileToZip(zip, songData.banner, this.files.banner);
    }
    
    if (songData.lyricsContent && this.files.lyrics) {
      zip.file(songData.lyrics, this.files.lyrics);
    }
  
    // Add BG change files
    if (songData.backgrounds) {
      for (const bg of songData.backgrounds) {
        if (bg.file && this.files.extra[bg.file]) {
          await this.addFileToZip(zip, bg.file, this.files.extra[bg.file]);
        }
      }
    }
  
    return zip;
  }
  
  /**
   * Adds a file with the given filename and data to the export zip.
   * @param {Object} zip - JSZip instance to add the file to.
   * @param {string} filename - File name inside the zip.
   * @param {Blob|string} data - File content.
   */
  async addFileToZip(zip, filename, data) {
    // Si es un Blob o File, leer como ArrayBuffer
    if (data instanceof Blob || data instanceof File) {
      const arrayBuffer = await data.arrayBuffer();
      zip.file(filename, arrayBuffer);
      return;
    }
    
    // Si es una URL (blob: o data:), fetch y convertir
    if (typeof data === 'string' && (data.startsWith('blob:') || data.startsWith('data:'))) {
      try {
        const response = await fetch(data);
        const blob = await response.blob();
        const arrayBuffer = await blob.arrayBuffer();
        zip.file(filename, arrayBuffer);
        return;
      } catch (error) {
        console.warn(`Failed to fetch file from URL: ${filename}`, error);
      }
    }
    
    // Si es una string base64
    if (typeof data === 'string') {
      const base64Data = data.includes('base64,') ? data.split('base64,')[1] : data;
      zip.file(filename, base64Data, { base64: true });
      return;
    }
    
    // Si es un ArrayBuffer
    if (data instanceof ArrayBuffer) {
      zip.file(filename, data);
      return;
    }
    
    // Si es un objeto con propiedades de archivo (para compatibilidad)
    if (data && typeof data === 'object' && data._file) {
      const arrayBuffer = await data._file.arrayBuffer();
      zip.file(filename, arrayBuffer);
      return;
    }
    
    console.warn(`Cannot add file to zip: ${filename} - unsupported data type`, typeof data);
  }

  /**
   * Saves a blob to the device or downloads it as a file.
   * @param {Blob} blob - Blob to save.
   * @param {string} filename - File name to save under.
   */
  async saveFile(blob, filename) {
    if (CURRENT_ENVIRONMENT === ENVIRONMENT.WEB) {
      // Download in browser
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } else if (CURRENT_ENVIRONMENT === ENVIRONMENT.CORDOVA || CURRENT_ENVIRONMENT === ENVIRONMENT.NWJS || CURRENT_ENVIRONMENT === ENVIRONMENT.PYWEBVIEW || CURRENT_ENVIRONMENT === ENVIRONMENT.NODE_FIREFOX) {
      await this.saveFileToFilesystem(blob, filename);
    }
  }
  
  /**
   * Writes a blob to the filesystem and returns the stored file.
   * @param {Blob} blob - Blob to write.
   * @param {string} filename - File name to write.
   * @returns {Promise<Object>} The stored file entry.
   */
  async saveFileToFilesystem(blob, filename) {
    const fileSystem = new FileSystemTools();
    const dirPath = EXTERNAL_DIRECTORY + EDITOR_OUTPUT_DIRECTORY;

    let outputDir;
    try {
      outputDir = await fileSystem.getDirectory(dirPath);
    } catch (e) {
      const rootDir = await fileSystem.getDirectory("");
      let gameDir;
      try {
        gameDir = await fileSystem.getDirectory(EXTERNAL_DIRECTORY);
      } catch (e2) {
        gameDir = await fileSystem.createDirectory(rootDir, EXTERNAL_DIRECTORY);
      }
      outputDir = await fileSystem.createDirectory(gameDir, EDITOR_OUTPUT_DIRECTORY);
    }

    await fileSystem.saveFile(outputDir, blob, filename);
  }
  
  /**
   * Sets the note type for a difficulty.
   * @param {number} difficultyIndex - Index of the difficulty to modify.
   */
  setDifficultyType(difficultyIndex) {
    const types = ["Beginner", "Easy", "Medium", "Hard", "Challenge"];
    const currentType = this.song.chart.difficulties[difficultyIndex].type;

    const carousel = new CarouselMenu(0, 0, game.width / 2, game.height / 2, {
      align: "left",
      bgcolor: "#8e44ad",
      fgcolor: "#ffffff",
      animate: true
    });
    game.onMenuIn && game.onMenuIn.dispatch('editorSetDifficulty', carousel);

    types.forEach(type => {
      carousel.addItem(type, () => {
        const oldKey = this.song.chart.difficulties[difficultyIndex].type + this.song.chart.difficulties[difficultyIndex].rating;
        this.song.chart.difficulties[difficultyIndex].type = type;
        const newKey = type + this.song.chart.difficulties[difficultyIndex].rating;

        if (this.song.chart.notes[oldKey]) {
          this.song.chart.notes[newKey] = this.song.chart.notes[oldKey];
          delete this.song.chart.notes[oldKey];
        }
        
        Account.stats.chartsWithDifficultySet++;

        this.showChartsMenu();
      });
    });

    carousel.addItem("< Back", () => this.showChartOptions(difficultyIndex));
    carousel.onCancel.add(() => this.showChartOptions(difficultyIndex));
  }

  /**
   * Sets the difficulty level rating for a difficulty.
   * @param {number} difficultyIndex - Index of the difficulty to modify.
   */
  setDifficultyRating(difficultyIndex) {
    const carousel = new CarouselMenu(0, 0, game.width / 2, game.height / 2, {
      align: "left",
      bgcolor: "#8e44ad",
      fgcolor: "#ffffff",
      animate: true
    });
    game.onMenuIn && game.onMenuIn.dispatch('editorSetRating', carousel);

    for (let i = 1; i <= 20; i++) {
      carousel.addItem(i.toString(), () => {
        const oldKey = this.song.chart.difficulties[difficultyIndex].type + this.song.chart.difficulties[difficultyIndex].rating;
        this.song.chart.difficulties[difficultyIndex].rating = i.toString();
        const newKey = this.song.chart.difficulties[difficultyIndex].type + i.toString();

        if (this.song.chart.notes[oldKey]) {
          this.song.chart.notes[newKey] = this.song.chart.notes[oldKey];
          delete this.song.chart.notes[oldKey];
        }

        this.showChartsMenu();
      });
    }

    carousel.addItem("< Back", () => this.showChartOptions(difficultyIndex));
    carousel.onCancel.add(() => this.showChartOptions(difficultyIndex));
  }

  /**
   * Deletes a difficulty from the song chart.
   * @param {number} difficultyIndex - Index of the difficulty to delete.
   */
  deleteDifficulty(difficultyIndex) {
    const diff = this.song.chart.difficulties[difficultyIndex];
    const key = diff.type + diff.rating;

    this.song.chart.difficulties.splice(difficultyIndex, 1);
    delete this.song.chart.notes[key];

    this.showChartsMenu();
    this.updateInfoText();
  }
  
  /**
   * Adds a new empty difficulty to the song chart.
   */
  addNewDifficulty() {
    const newDiff = {
      type: "Medium",
      rating: "1"
    };
    this.song.chart.difficulties.push(newDiff);
    this.song.chart.notes[newDiff.type + newDiff.rating] = [];
    this.showChartsMenu();
    this.updateInfoText();
  }

  /**
   * Opens the metadata editing screen for the current song.
   */
  showMetadataEdit() {
    window.mainCarousel?.destroy();
    
    const carousel = new CarouselMenu(0, 0, game.width / 2, game.height / 2, {
      align: "left",
      bgcolor: "#16a085",
      fgcolor: "#ffffff",
      animate: true
    });
  
    carousel.addItem("(Edit Title|Editar Título)", () => this.editMetadataField("title"));
    carousel.addItem("(Edit Subtitle|Editar Subtítulo)", () => this.editMetadataField("subtitle"));
    carousel.addItem("(Edit Artist|Editar Artista)", () => this.editMetadataField("artist"));
    carousel.addItem("(Edit Genre|Editar Género)", () => this.editMetadataField("genre"));
    carousel.addItem("(Edit Credit|Editar Crédito)", () => this.editMetadataField("credit"));
    carousel.addItem("(Edit BPM|Editar BPM)", () => this.editSongBpm());
    carousel.addItem("(Edit Offset|Editar Offset)", () => this.editSongOffset());
    carousel.addItem("(Edit Sample Start|Editar Inicio de Muestra)", () => this.editSampleStart());
    carousel.addItem("(Edit Sample Length|Editar Duración de Muestra)", () => this.editSampleLength());
  
    carousel.addItem("< (Back|Volver)", () => this.showEditMenu());
    carousel.onCancel.add(() => this.showEditMenu());
  }

  /**
   * Edits a metadata field for the current song via text input.
   * @param {string} field - Name of the metadata field to edit.
   */
  editMetadataField(field) {
    const currentValue = this.song.chart[field] || "";
    
    const keyboard = new OnScreenKeyboard(10, 44);
    keyboard.x += 2;
    
    window.focusedElement = new TextInput({
      text: currentValue,
      maxLength: 28,
      useNewline: true,
      width: 14,
      height: 2,
      x: 72,
      y: 28,
      onConfirm: (newValue) => {
        this.song.chart[field] = newValue;
        this.showMetadataEdit();
        this.updateInfoText();
        keyboard.destroy();
        window.focusedElement = null;
      },
      onCancel: () => {
        this.showMetadataEdit();
        keyboard.destroy();
        window.focusedElement = null;
      }
    });
  }
  
  /**
   * Opens the numeric input and on-screen numeric keyboard.
   * @param {Object} [parameters={}] - Numeric input options
   * @param {number} [parameters.value=0] - Initial value
   * @param {number} [parameters.min=0] - Minimum allowed value
   * @param {number} [parameters.max=1000] - Maximum allowed value
   * @param {number} [parameters.decimals=0] - Number of decimal places
   * @param {number} [parameters.x=80] - Input x position
   * @param {number} [parameters.y=54] - Input y position
   * @param {Function} [parameters.onConfirm] - Called with the confirmed numeric value
   * @param {Function} [parameters.onCancel] - Called when input is cancelled
   */
  numberInput({
    value = 0,
    min = 0,
    max = 1000,
    decimals = 0,
    x = 80,
    y = 54,
    onConfirm = null,
    onCancel = null
  }) {
    this.menuVisible = true;
    
    const WIDTH = 5;
      
    const keyboard = new NumericTypeOnScreenKeyboard();
    keyboard.x = x - 2;
    keyboard.y = y + 16;
    
    window.focusedElement = new NumberInput({
      text: value,
      min: min,
      max: max,
      decimals: decimals,
      x: x + (WIDTH * 8 / 2),
      y: y,
      width: WIDTH,
      height: 2,
      onConfirm: (value) => {
        this.menuVisible = false;
        keyboard.destroy();
        window.focusedElement = null;
        onConfirm(value);
      },
      onCancel: () => {
        this.menuVisible = false;
        keyboard.destroy();
        window.focusedElement = null;
        onCancel();
      }
    });
  }
  
  /**
   * Opens a text input to change the song BPM.
   */
  editSongBpm() {
    const bpm = this.song.chart.bpmChanges[0]?.bpm || 120;
    
    this.numberInput({
      value: bpm,
      min: 0,
      max: 3000,
      decimals: 2,
      onConfirm: (value) => {
        if (!this.song.chart.bpmChanges[0]) {
          this.song.chart.bpmChanges[0] = { beat: 0, bpm: value, sec: 0 };
        } else {
          this.song.chart.bpmChanges[0].bpm = value;
        }
        this.showMetadataEdit();
        this.updateInfoText();
        notifications.show(__("BPM (UPDATED|ACTUALIZADO)"));
      },
      onCancel: () => {
        this.showMetadataEdit();
      }
    });
  }

  /**
   * Opens a text input to change the song offset.
   */
  editSongOffset() {
    const offset = this.song.chart.offset || 0;
    
    this.numberInput({
      value: offset,
      min: -32,
      max: +32,
      decimals: 3,
      onConfirm: (value) => {
        this.song.chart.offset = value;
        this.showMetadataEdit();
        notifications.show(__("AUDIO OFFSET (UPDATED|ACTUALIZADO)"));
      },
      onCancel: () => {
        this.showMetadataEdit();
      }
    });
  }

  /**
   * Opens a text input to change the sample start time.
   */
  editSampleStart() {
    const sampleStart = this.song.chart.sampleStart || 0;
    
    this.numberInput({
      value: sampleStart,
      min: 0,
      max: this.getEditorAudioDuration() || 100,
      decimals: 1,
      onConfirm: (value) => {
        this.song.chart.sampleStart = value;
        if (this.audioBuffer || (this.audio && this.audio.src)) {
          this.playPreview(value, this.song.chart.sampleLength);
        }
        this.updateInfoText();
        this.showMetadataEdit();
        notifications.show(__("SAMPLE START (UPDATED|ACTUALIZADO)"));
      },
      onCancel: () => {
        this.showMetadataEdit();
      }
    });
  }

  /**
   * Opens a text input to change the sample length.
   */
  editSampleLength() {
    const sampleLength = this.song.chart.sampleLength || 10;
    
    this.numberInput({
      value: sampleLength,
      min: 1,
      max: 30,
      decimals: 1,
      onConfirm: (value) => {
        this.song.chart.sampleLength = value;
        this.updateInfoText();
        this.showMetadataEdit();
        notifications.show("SAMPLE LENGTH UPDATED");
      },
      onCancel: () => {
        this.showMetadataEdit();
      }
    });
  }

  /**
   * Opens file loaders for the currently selected background change.
   */
  editBGChangeFiles() {
    const carousel = new CarouselMenu(0, 0, game.width / 2, game.height / 2, {
      align: "left",
      bgcolor: "#d35400",
      fgcolor: "#ffffff",
      animate: true
    });
    game.onMenuIn && game.onMenuIn.dispatch('editorEditBgChangeFiles', carousel);
  
    this.song.chart.backgrounds.forEach((bg, index) => {
      const fileName = bg.file ? bg.file.split("/").pop() : "(No file|Sin archivo)";
      carousel.addItem(fileName,
        () => this.showBGChangeMenu(index),
        { bg, fileName, index }
      );
    });
    
    carousel.onSelect.add((index, item) => {
      if (item.data && item.data.bg) {
        const bg = item.data.bg;
        
        this.songInfoText.write(`${item.data.fileName}
  
  TYPE: ${item.data.fileName == '-nosongbg-' ? 'NONE' : bg.type}
  INDEX: ${index + 1}
  TIME: ${TimeUtils.formatTime(this.chartRenderer.beatToSec(bg.beat))}
  BEAT: ${bg.beat}`);
  
        this.songInfoText.wrap(game.width / 2 - 8);
      }
    });
    
    carousel.selectIndex(0);
  
    carousel.addItem("< (Back|Volver)", () => this.showFileMenu());
    carousel.onCancel.add(() => this.showFileMenu());
  }
  
  /**
   * Opens the background change edit menu for a background entry.
   * @param {number} bgIndex - Index of the background change to edit.
   */
  showBGChangeMenu(bgIndex) {
    const bg =  this.song.chart.backgrounds[bgIndex];
    
    const carousel = new CarouselMenu(0, 0, game.width / 2, game.height / 2, {
      align: "left",
      bgcolor: "#d35400",
      fgcolor: "#ffffff",
      animate: true
    });
    
    if (bg) {
      carousel.addItem("(REPLACE|REEMPLAZAR)", () => {
        this.pickFile("image/*,video/*", async event => {
          const file = event.target.files[0];
          bg.file = file.name;
          this.files.extra[file.name] = FileTools.extractBase64(URL.createObjectURL(file));
          this.showBGChangeMenu(bgIndex);
        }, () => this.showBGChangeMenu(bgIndex));
      });
      
      carousel.addItem("(REMOVE|ELIMINAR)", () => {
        this.song.chart.backgrounds.splice(bgIndex, 1);
        this.chartRenderer.removeTag(bg.beat, 'bg');
        delete this.files.extra[bg.file];
        this.showBGChangeMenu(bgIndex);
      });
    }
    
    carousel.addItem("< (Back|Volver)", () => this.editBGChangeFiles());
    carousel.onCancel.add(() => this.editBGChangeFiles());
  }

  /**
   * Resets the editor and returns to the home screen.
   */
  createNewSongAndReload() {
    if (this.bpmDetector) this.bpmDetector.clearCache();
    if (window._editorAudioSyncCache) { window._editorAudioSyncCache.key = null; window._editorAudioSyncCache.buffer = null; }
    this.padManiacsData = PadManiacsJSON.createEmpty();
    this.song = this.createNewSong();
    game.state.start("Editor");
  }

  /**
   * Saves the current song to the filesystem and leaves the editor.
   */
  saveAndExit() {
    this.showHomeScreen();
  }

  /**
   * Clears leftover editor UI elements and input listeners.
   */
  clearUI() {
    if (this.mainCarousel) {
      this.mainCarousel.destroy();
      this.mainCarousel = null;
    }
    if (this.songInfoText) {
      this.songInfoText.destroy();
      this.songInfoText = null;
    }
    if (this.bannerSprite) {
      this.bannerSprite.visible = false;
    }
    window.mainCarousel?.destroy?.();
  }


  /**
   * Ensures the sidecar data and chart share an initialized marker array.
   * @returns {Array} The editable marker array.
   */
  ensureMarkers() {
    if (!this.padManiacsData) this.padManiacsData = (typeof PadManiacsJSON !== "undefined") ? PadManiacsJSON.createEmpty() : { version: 1, markers: [] };
    if (!this.song.chart.markers) this.song.chart.markers = this.padManiacsData.markers;
    this.padManiacsData.markers = this.song.chart.markers;
    return this.song.chart.markers;
  }

  /**
   * Returns the marker at the current cursor beat, if any.
   * @returns {Object|undefined} The matching marker entry.
   */
  getMarker() {
    const markers = (this.song && this.song.chart && this.song.chart.markers) || [];
    return markers.find(m => Math.abs(m.beat - this.cursorBeat) < 0.001);
  }

  /**
   * Adds a marker at the current cursor beat and persists sidecar data.
   */
  addMarker() {
    const markers = this.ensureMarkers();
    if (!this.getMarker()) {
      markers.push({ beat: this.cursorBeat });
      markers.sort((a, b) => a.beat - b.beat);
      this.savePadManiacsData();
      notifications.show(__("(Marker added|Marcador añadido)"));
    }
  }

  /**
   * Removes the marker at the current cursor beat and persists sidecar data.
   */
  removeMarker() {
    const markers = this.ensureMarkers();
    const idx = markers.findIndex(m => Math.abs(m.beat - this.cursorBeat) < 0.001);
    if (idx !== -1) {
      markers.splice(idx, 1);
      this.savePadManiacsData();
      notifications.show(__("(Marker removed|Marcador eliminado)"));
    }
  }

  /**
   * Loads PadManiacs sidecar data from the song folder or file map.
   */
  async loadPadManiacsData() {
    const chart = this.song && (this.song.chart || this.song);
    let data = (typeof PadManiacsJSON !== "undefined") ? PadManiacsJSON.createEmpty() : { version: 1, markers: [] };
    try {
      if ((CURRENT_ENVIRONMENT === ENVIRONMENT.CORDOVA || CURRENT_ENVIRONMENT === ENVIRONMENT.NWJS || CURRENT_ENVIRONMENT === ENVIRONMENT.PYWEBVIEW || CURRENT_ENVIRONMENT === ENVIRONMENT.NODE_FIREFOX) && chart && chart.externalPath) {
        const fs = new FileSystemTools();
        const dir = await fs.getDirectory(chart.externalPath);
        data = await PadManiacsJSON.loadFromDirectory(fs, dir);
      } else if (chart && chart.files) {
        data = await PadManiacsJSON.loadFromFileMap(chart.files);
      }
    } catch (e) {}
    if (!chart) return;
    this.padManiacsData = data;
    this.song.chart.markers = this.padManiacsData.markers;
    if (this.chartRenderer) {
      this.chartRenderer.chart = this.song.chart;
      this.chartRenderer.markers = this.song.chart.markers;
    }
  }

  /**
   * Persists PadManiacs sidecar data to the song's external folder when supported.
   */
  async savePadManiacsData() {
    if (!this.padManiacsData) return;
    if (CURRENT_ENVIRONMENT !== ENVIRONMENT.CORDOVA && CURRENT_ENVIRONMENT !== ENVIRONMENT.NWJS && CURRENT_ENVIRONMENT !== ENVIRONMENT.PYWEBVIEW && CURRENT_ENVIRONMENT !== ENVIRONMENT.NODE_FIREFOX) return;
    const chart = this.song && (this.song.chart || this.song);
    const dirPath = chart && chart.externalPath;
    if (!dirPath) return;
    if (chart.isLocal && !chart.isExternal) return;
    try {
      const fs = new FileSystemTools();
      const dir = await fs.getDirectory(dirPath);
      await PadManiacsJSON.saveToDirectory(fs, dir, this.padManiacsData);
    } catch (e) {}
  }

  /**
   * Formats a duration in seconds as MM:SS for the marker list.
   * @param {number} seconds - Time in seconds.
   * @returns {string} Formatted time label.
   */
  formatMarkerTime(seconds) {
    const t = Math.max(0, seconds || 0);
    const m = Math.floor(t / 60);
    const sec = Math.floor(t % 60);
    return `${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
  }

  /**
   * Opens the modal overlay listing all chart markers for navigation.
   */
  openMarkerList() {
    const markers = this.ensureMarkers();
    if (!markers.length) {
      notifications.show(__("(No markers|Sin marcadores)"));
      return;
    }
    this.menuVisible = true;
    this.markerListActive = true;
    this.markerListPrevBeat = this.cursorBeat;

    const falling = (Account.settings.scrollDirection || 'falling') === 'falling';
    const asc = markers.slice().sort((a, b) => a.beat - b.beat);
    const ordered = falling ? asc.slice().reverse() : asc;
    const items = ordered.map(m => {
      const time = this.chartRenderer ? this.chartRenderer.beatToSec(m.beat) : 0;
      return { label: `• ${this.formatMarkerTime(time)}`, beat: m.beat };
    });

    let nearest = 0;
    let best = Infinity;
    for (let i = 0; i < ordered.length; i++) {
      const d = Math.abs(ordered[i].beat - this.cursorBeat);
      if (d < best) { best = d; nearest = i; }
    }

    const overlay = game.add.group();
    const bg = game.add.graphics(0, 0, overlay);
    bg.beginFill(0x000000, 0.65);
    bg.drawRect(0, 0, game.width, game.height);
    bg.endFill();

    const title = new Text(8, 4, __("MARKERS||MARCADORES"), FONTS.default, overlay);
    title.tint = 0x76fcde;

    const menu = new CarouselMenu(4, 16, game.width - 8, game.height - 20, {
      silent: true,
      disableNavigation: true,
      disableConfirm: true,
      disableCancel: true,
      disableMouse: true,
      animate: false,
      bgcolor: '#1e2930',
      itemHeight: 8,
      itemSpacing: 1,
      margin: { top: 2, bottom: 2, left: 2, right: 2 }
    });
    game.onMenuIn && game.onMenuIn.dispatch('editorMarkers', menu);
    overlay.add(menu);

    items.forEach(it => menu.addItem(it.label, null, { beat: it.beat }));
    menu.selectedIndex = Math.max(0, Math.min(nearest, items.length - 1));
    menu.updateSelection();
    menu.onSelect.add((index, item) => {
      if (item && item.data) this.previewMarker(item.data.beat);
    });

    /** @type {Phaser.Group|null} Container holding the marker list overlay. */
    this.markerListUI = overlay;
    /** @type {CarouselMenu|null} Carousel used to navigate markers. */
    this.markerCarousel = menu;
    if (game.world) game.world.bringToTop(overlay);

    const sel = menu.items[menu.selectedIndex];
    if (sel && sel.data) this.previewMarker(sel.data.beat);
  }

  /**
   * Moves the cursor and chart view to preview a marker beat.
   * @param {number} beat - Marker beat to preview.
   */
  previewMarker(beat) {
    this.cursorBeat = beat;
    if (this.chartRenderer && this.chartRenderer.seek) this.chartRenderer.seek(beat, { smooth: true, ease: 'Bounce', duration: 90 });
    this.updateCursorPosition();
    this.updateInfoText();
  }

  /**
   * Closes the marker list overlay and optionally keeps the previewed beat.
   * @param {boolean} confirm - True to keep the selected marker position.
   */
  closeMarkerList(confirm) {
    if (!this.markerListActive) return;
    if (!confirm) {
      this.cursorBeat = this.markerListPrevBeat;
      if (this.chartRenderer && this.chartRenderer.seek) this.chartRenderer.seek(this.cursorBeat, { smooth: true, ease: 'Bounce', duration: 90 });
      this.updateCursorPosition();
      this.updateInfoText();
    }
    if (this.markerListUI) {
      this.markerListUI.destroy(true);
      this.markerListUI = null;
    }
    this.markerCarousel = null;
    this.markerListActive = false;
    this.menuVisible = false;
  }

  /**
   * Handles gamepad navigation while the marker list overlay is open.
   */
  handleMarkerListInput() {
    const menu = this.markerCarousel;
    if (!menu) { this.closeMarkerList(false); return; }
    if (gamepad.pressed.up) {
      menu.navigate(-1);
    }
    if (gamepad.pressed.down) {
      menu.navigate(1);
    }
    if (gamepad.pressed.left) {
      menu.navigate(-1, true);
    }
    if (gamepad.pressed.right) {
      menu.navigate(1, true);
    }
    if (gamepad.pressed.a || gamepad.pressed.start) {
      this.closeMarkerList(true);
      return;
    }
    if (gamepad.pressed.b) {
      this.ignoreBInput = true;
      this.holdBStartTime = null;
      this.closeMarkerList(false);
      return;
    }
  }


  // BPM/Stop/BG change methods
  /**
   * Detects BPM automatically from the loaded audio and shows a results table.
   * Results are cached per audio file and re-shown on subsequent runs.
   */
  detectBPM() {
    if (!this.audioBuffer) {
      notifications.show(__("Load audio first||Carga el audio primero"));
      return;
    }
    if (this.isPlaying) this.stopPlayback();
    this.abortPreview();
    this.menuVisible = true;

    const audioKey = this.song && this.song.chart ? (this.song.chart.audioUrl || this.song.chart.audio || null) : null;
    const detector = this.bpmDetector;
    const cached = audioKey && detector && detector._cacheKey === audioKey && detector._cacheResults;

    if (cached) {
      this.showBpmResultsOverlay(detector._cacheResults.slice());
      return;
    }

    this.showLoadingScreen(__("Analyzing BPM...||Analizando BPM..."));
    const buffer = this.audioBuffer;

    setTimeout(() => {
      let results = [];
      try {
        if (detector) {
          const out = detector.detect(buffer, { cacheKey: audioKey });
          results = out && out.results ? out.results : [];
        }
      } catch (e) {
        console.error("BPM detection failed:", e);
        results = [];
      }
      this.hideLoadingScreen();
      this.showBpmResultsOverlay(results);
    }, 50);
  }

  /**
   * Displays detected BPM results in a table overlay (graphics-drawn). Informational only.
   * @param {Array} results - [{bpm, offset, fitness, confidence}]
   */
  showBpmResultsOverlay(results) {
    this.menuVisible = true;

    const overlay = game.add.group();

    const dim = game.add.graphics(0, 0);
    dim.beginFill(0x000000, 0.75);
    dim.drawRect(0, 0, game.width, game.height);
    dim.endFill();
    overlay.add(dim);

    const panelW = 220;
    const rowH = 14;
    const headerH = 16;
    const rows = (results && results.length) ? results.length : 1;
    const panelH = 28 + headerH + rows * rowH + 16;
    const px = Math.floor((game.width - panelW) / 2);
    const py = Math.floor((game.height - panelH) / 2);

    const panel = game.add.graphics(0, 0);
    panel.beginFill(0x1a1a2e, 0.98);
    panel.drawRect(px, py, panelW, panelH);
    panel.endFill();
    panel.lineStyle(1, 0x3498db, 1);
    panel.drawRect(px, py, panelW, panelH);
    // separators
    panel.lineStyle(1, 0x34495e, 1);
    panel.moveTo(px + 1, py + 20);
    panel.lineTo(px + panelW, py + 20);
    panel.moveTo(px + 1, py + 20 + headerH);
    panel.lineTo(px + panelW, py + 20 + headerH);
    const col1 = px + 34;
    const col2 = px + 122;
    panel.moveTo(col1, py + 20);
    panel.lineTo(col1, py + 20 + headerH + rows * rowH);
    panel.moveTo(col2, py + 20);
    panel.lineTo(col2, py + 20 + headerH + rows * rowH);
    // row lines
    for (let i = 1; i < rows; i++) {
      const ly = py + 20 + headerH + i * rowH;
      panel.moveTo(px + 1, ly);
      panel.lineTo(px + panelW, ly);
    }
    overlay.add(panel);

    const title = new Text(px + panelW / 2, py + 5, __("BPM Detection Results||BPM detectados"), FONTS.default);
    title.anchor.set(0.5, 0);
    overlay.add(title);

    const hy = py + 23;
    const hRank = new Text(px + 6, hy, "#", FONTS.tiny || FONTS.default);
    const hBpm = new Text(col1 + 6, hy, "BPM", FONTS.tiny || FONTS.default);
    const hConf = new Text(col2 + 6, hy, __("CONF||CONF"), FONTS.tiny || FONTS.default);
    hRank.tint = 0xaaaaaa; hBpm.tint = 0xaaaaaa; hConf.tint = 0xaaaaaa;
    overlay.add(hRank); overlay.add(hBpm); overlay.add(hConf);

    if (results && results.length) {
      for (let i = 0; i < results.length; i++) {
        const r = results[i];
        const ry = py + 20 + headerH + i * rowH + 2;
        const conf = typeof r.confidence === "number" ? Math.round(r.confidence * 100) : 0;
        const bpmVal = (typeof r.bpm === "number" ? r.bpm : 0).toFixed(2);
        const tr = new Text(px + 8, ry, String(i + 1), FONTS.tiny || FONTS.default);
        const tb = new Text(col1 + 6, ry, bpmVal, FONTS.tiny || FONTS.default);
        const tc = new Text(col2 + 6, ry, conf + "%", FONTS.tiny || FONTS.default);
        tb.tint = 0x00ffcc;
        tc.tint = 0xffcc00;
        overlay.add(tr); overlay.add(tb); overlay.add(tc);
      }
    } else {
      const ry = py + 20 + headerH + 2;
      const none = new Text(px + panelW / 2, ry, __("No results found||Sin resultados"), FONTS.tiny || FONTS.default);
      none.anchor.set(0.5, 0);
      overlay.add(none);
    }

    const hint = new Text(px + panelW / 2, py + panelH - 12, __("Press B to close||Pulsa B cerrar"), FONTS.tiny || FONTS.default);
    hint.anchor.set(0.5, 0);
    hint.tint = 0x888888;
    overlay.add(hint);

    const close = key => {
      if (key === "b" || key === "start" || key === "a") {
        if (key === "b") {
          this.ignoreBInput = true;
          this.holdBStartTime = null;
        }
        gamepad.signals.pressed.any.remove(close);
        overlay.destroy(true);
        this.menuVisible = false;
      }
    };
    gamepad.signals.pressed.any.add(close);
  }

  /**
   * Shows step generation configuration (Settings-like window).
   */
  showStepGeneratorConfig() {
    if (this.menuVisible) return;
    this.menuVisible = true;

    const totalBeats = (typeof StepGenerator !== "undefined" && StepGenerator.getSongTotalBeats)
      ? StepGenerator.getSongTotalBeats(this)
      : 256;
    const snapStep = this.getDivisionSize ? this.getDivisionSize() : 0.25;
    const startDefault = this.getSnappedBeat ? this.getSnappedBeat(this.cursorBeat) : (this.cursorBeat || 0);

    const cfg = {
      startBeat: Math.max(0, Math.min(totalBeats, startDefault)),
      lengthBeats: 16,
      autoSnap: 1,
      rating: 5,
      removeExisting: 1,
      style: 0,
      allowJumps: 1
    };
    if (cfg.startBeat + cfg.lengthBeats > totalBeats) {
      cfg.lengthBeats = Math.max(1, Math.floor(totalBeats - cfg.startBeat));
    }
    if (cfg.lengthBeats < 1) cfg.lengthBeats = 1;

    const bg = game.add.graphics(0, 0);
    bg.beginFill(0x000000, 0.65);
    bg.drawRect(0, 0, game.width, game.height);
    bg.endFill();

    const wm = new WindowManager();
    const w = wm.createWindow(2, 1, 26, 15, "1");
    w.fontTint = 0x76fcde;
    if (w && w.bringToTop) w.bringToTop();

    w.addRangeItem(__("Start Beat||Beat inicial"), 0, Math.max(0, totalBeats), snapStep, cfg.startBeat, "", v => { cfg.startBeat = v; });
    w.addRangeItem(__("(Length|Longitud) (beats))"), 1, Math.max(1, Math.ceil(totalBeats)), 1, cfg.lengthBeats, "", v => { cfg.lengthBeats = v; });
    w.addSettingItem(__("(Snap Mode|Modo de snap)"), [__("Editor Snap||Snap del editor"), __("Auto (onsets)")], cfg.autoSnap, i => { cfg.autoSnap = i; });
    w.addRangeItem(__("(Step Rating|Nivel) (rating)"), 1, 20, 1, cfg.rating, "", v => { cfg.rating = v; });
    const styles = ["Stream", "Jumpstream", "Technical", "Stamina", "DDR"];
    w.addSettingItem(__("(Style|Estilo)"), styles, cfg.style, i => { cfg.style = i; });
    w.addSettingItem(__("(Conflicts|Conflictos)"), [__("(Overwrite collisions|Sobrescribir colisiones)"), __("(Remove in range|Eliminar en rango)")], cfg.removeExisting, i => { cfg.removeExisting = i; });
    w.addSettingItem(__("(Allow Jumps|Permitir jumps)"), [__("(No|No)"), __("(Yes|Sí)")], cfg.allowJumps, i => { cfg.allowJumps = i; });

    let closed = false;
    const close = () => {
      if (closed) return;
      closed = true;
      try { wm.closeAll(); } catch (e) {}
      try { wm.clearAll(true); } catch (e) {}
      if (this.stepGenBg) { try { this.stepGenBg.destroy(); } catch (e) {} }
      this.stepGenBg = null;
      this.stepGenWM = null;
      this.stepGenWindow = null;
      this.menuVisible = false;
    };

    w.addItem(__("(Generate|Generar)"), "", () => {
      const tb = (typeof StepGenerator !== "undefined" && StepGenerator.getSongTotalBeats)
        ? StepGenerator.getSongTotalBeats(this)
        : totalBeats;
      let s = Math.max(0, Math.min(tb, Number(cfg.startBeat) || 0));
      let l = Math.max(1, Math.min(tb, Math.round(Number(cfg.lengthBeats) || 1)));
      if (s + l > tb) l = Math.max(1, Math.floor(tb - s));
      if (l < 1) l = 1;
      const finalCfg = {
        startBeat: s,
        lengthBeats: l,
        autoSnap: cfg.autoSnap === 1,
        rating: cfg.rating,
        style: styles[cfg.style] || "Stream",
        removeExisting: cfg.removeExisting === 1,
        allowJumps: cfg.allowJumps === 1
      };
      close();
      this.runStepGeneration(finalCfg);
    });

    w.addItem("< (Back|Volver)", "", () => close(), true);
    w.onCancel.add(() => {
      this.ignoreBInput = true;
      this.holdBStartTime = null;
      close();
    });

    wm.focus(w);
    /** @type {Phaser.Graphics|null} Dimming background for the step generator window. */
    this.stepGenBg = bg;
    /** @type {WindowManager|null} Window manager for the step generator dialog. */
    this.stepGenWM = wm;
    /** @type {Window|null} Active step generator settings window. */
    this.stepGenWindow = w;
  }

  /**
   * Runs automatic step generation for a configured section.
   * @param {Object} cfg
   */
  runStepGeneration(cfg) {
    if (typeof StepGenerator === "undefined") {
      notifications.show(__("Step generator unavailable||Generador no disponible"), 2000, "error");
      return;
    }
    if (cfg.autoSnap && !this.audioBuffer) {
      cfg.autoSnap = false;
      notifications.show(__("No audio, using editor snap||Sin audio, usando snap del editor"));
    }
    this.showLoadingScreen(__("Generating steps...||Generando pasos..."));
    setTimeout(() => {
      let result = { placed: 0, removed: 0 };
      try {
        result = StepGenerator.generate(this, cfg) || result;
      } catch (e) {
        console.error("Step generation failed:", e);
        result = { placed: 0, removed: 0, error: true };
      }
      this.hideLoadingScreen();
      this.menuVisible = false;
      if (result.error) {
        notifications.show(__("Step generation failed||Fallo al generar pasos"), 2000, "error");
      } else {
        notifications.show(__(`(Generated|Generados) ${result.placed} (steps|pasos)`));
      }
    }, 50);
  }

  /**
   * Adds a new BPM change at the current cursor beat.
   */
  addBPMChange() {
    const beat = this.getSnappedBeat(this.cursorBeat);
    this.numberInput({
      value: 120,
      min: 0,
      max: 3000,
      decimals: 2,
      onConfirm: (value) => {
        this.song.chart.bpmChanges.push({
          beat: beat,
          bpm: value,
          sec: this.chartRenderer.beatToSec(beat)
        });
        this.song.chart.bpmChanges.sort((a, b) => a.beat - b.beat);
        this.rearrangeNotes();
        this.updateInfoText();
        this.menuVisible = false;
      }
    });
  }

  /**
   * Returns the BPM change at the current cursor beat, if any.
   * @returns {Object|undefined} The matching BPM change.
   */
  getBPMChange() {
    const bpmChanges = this.song.chart.bpmChanges || [];
    const exact = bpmChanges.find(bpm => Math.abs(bpm.beat - this.cursorBeat) < 0.001);
    return exact || this.findNearbyOffGridEvent(bpmChanges, null, this.cursorBeat);
  }

  /**
   * Edits the BPM value of a BPM change entry.
   * @param {Object} [target] - BPM change to edit; defaults to the one at the cursor.
   */
  editBPMChange(target) {
    const bpmChange = target || this.getBPMChange();
    if (bpmChange) {
      this.numberInput({
        value: bpmChange.bpm,
        min: 0,
        max: 3000,
        decimals: 2,
        onConfirm: (bpm) => {
          const index = this.song.chart.bpmChanges.indexOf(bpmChange);
          if (index != -1) this.song.chart.bpmChanges[index].bpm = bpm;
          this.rearrangeNotes();
          this.updateInfoText();
        }
      });
    }
  }
  
  /**
   * Removes the BPM change located at the cursor beat.
   */
  removeBPMChange() {
    const bpmChange = this.getBPMChange();
    if (bpmChange) {
      const index = this.song.chart.bpmChanges.indexOf(bpmChange);
      this.chartRenderer.removeTag(bpmChange.beat, 'bpm');
      this.song.chart.bpmChanges.splice(index, 1);
      this.rearrangeNotes();
    }
    this.updateInfoText();
  }

  /**
   * Adds a new stop duration at the current cursor beat.
   */
  addStop() {
    const beat = this.getSnappedBeat(this.cursorBeat);
    this.numberInput({
      value: 1,
      min: 0,
      max: 360,
      decimals: 3,
      onConfirm: (length) => {
        this.song.chart.stops.push({
          beat: beat,
          len: length,
          sec: this.chartRenderer.beatToSec(beat)
        });
        this.song.chart.stops.sort((a, b) => a.beat - b.beat);
        this.rearrangeNotes();
        this.updateInfoText();
      }
    });
  }

  /**
   * Returns the stop at the current cursor beat, if any.
   * @returns {Object|undefined} The matching stop entry.
   */
  getStop() {
    const stops = this.song.chart.stops || [];
    const exact = stops.find(s => Math.abs(s.beat - this.cursorBeat) < 0.001);
    return exact || this.findNearbyOffGridEvent(stops, null, this.cursorBeat);
  }

  /**
   * Edits the duration of the stop at the current cursor beat.
   */
  editStop() {
    const stop = this.getStop();
    if (stop) {
      this.numberInput({
        text: stop.len,
        min: 0,
        max: 360,
        decimals: 3,
        onConfirm: (length) => {
          const index = this.song.chart.stops.indexOf(stop);
          if (index != -1) this.song.chart.stops[index].len = length;
          this.rearrangeNotes();
          this.updateInfoText();
        }
      });
    }
  }
  
  /**
   * Removes the stop located at the cursor beat.
   */
  removeStop() {
    const stop = this.getStop();
    if (stop) {
      const index = this.song.chart.stops.indexOf(stop);
      this.song.chart.stops.splice(index, 1);
      this.chartRenderer.removeTag(stop.beat, 'stop');
      this.rearrangeNotes();
    }
    this.updateInfoText();
  }

  /**
   * Adds a background change at the cursor from a picked image or video file.
   */
  addBGChange() {
    const beat = this.getSnappedBeat(this.cursorBeat);
    this.pickFile("image/*,video/*", async event => {
      const file = event.target.files[0];
      const fileType = file.type.includes("video") ? "video" : "image";
      const url = URL.createObjectURL(file);
      this.song.chart.backgrounds.push({
        beat: beat,
        file: file.name,
        url: url,
        opacity: 1,
        fadeIn: 0,
        fadeOut: 0,
        effect: 0,
        type: fileType
      });
      this.song.chart.backgrounds.sort((a, b) => a.beat - b.beat);
      this.files.extra[file.name] = await FileTools.urlToBase64(url);
      this.updateInfoText();
    });
  }
  
  /**
   * Ensures a background change exists for songs that have no background entry.
   */
  addNoSongBgChange() {
    this.song.chart.backgrounds.push({
      beat: this.getSnappedBeat(this.cursorBeat),
      file: "-nosongbg-",
      url: "",
      opacity: 1,
      fadeIn: 0,
      fadeOut: 0,
      effect: 0,
      type: "image"
    });
    this.song.chart.backgrounds.sort((a, b) => a.beat - b.beat);
  }

  /**
   * Returns the background change at the current cursor beat, if any.
   * @returns {Object|undefined} The matching background change.
   */
  getBGChange() {
    const backgrounds = this.song.chart.backgrounds || [];
    const exact = backgrounds.find(bg => Math.abs(bg.beat - this.cursorBeat) < 0.001);
    return exact || this.findNearbyOffGridEvent(backgrounds, null, this.cursorBeat);
  }
  
  /**
   * Replaces the media file of an existing background change.
   * @param {Object} [target] - Background change to edit; defaults to the one at the cursor.
   */
  editBGChange(target) {
    const bgChange = target || this.getBGChange();
    if (bgChange) {
      this.pickFile("image/*,video/*", async event => {
        const file = event.target.files[0];
        const fileType = file.type.includes("video") ? "video" : "image";
        const url = URL.createObjectURL(file);
        const index = this.song.chart.backgrounds.indexOf(bgChange);
        this.song.chart.backgrounds[index].file = file.name;
        this.song.chart.backgrounds[index].url = url;
        this.files.extra[file.name] = FileTools.extractBase64(url);
        this.updateInfoText();
      });
    }
    this.updateInfoText();
  }
  
  /**
   * Removes the background change located at the cursor beat.
   */
  removeBGChange() {
    const bgChange = this.getBGChange();
    if (bgChange) {
      const index = this.song.chart.backgrounds.indexOf(bgChange);
      this.song.chart.backgrounds.splice(index, 1);
      this.chartRenderer.removeTag(bgChange.beat, 'bg');
      delete this.files.extra[bgChange.file];
    }
    this.updateInfoText();
  }

  /**
   * Renders the chart and handles per-screen editing input each frame.
   */
  update() {
    gamepad.update();
    
    Account.stats.editorTimeSpent += game.time.elapsed / 1000;
    
    const { now, beat } = this.getCurrentTime();
    
    if (notifications.notificationWindow) notifications.notificationWindow.bringToTop();

    if (this.currentScreen === "metadata") {
      this.lyricsText.visible = false;
      this.icons.visible = true;
      
      const updateIconTint = (icon, enabled) => icon.tint = enabled ? 0xffffff : 0x888888;
      
      updateIconTint(this.audioIcon, !!this.files.audio);
      updateIconTint(this.bgIcon, !!this.files.background)
      updateIconTint(this.bnIcon, !!this.files.banner);
      updateIconTint(this.lrcIcon, this.files.lyrics && this.files.lyrics.length);
      updateIconTint(this.extraIcon, this.files.extra && Object.entries(this.files.extra).length);
    } else if (this.currentScreen === "chartEdit") {
      this.chartRenderer.render(now, beat);
      this.updateBgPreview(now, beat);
      
      if (this.stepGenWM) {
        this.stepGenWM.update();
      }
      
      this.handleChartEditInput();
      this.icons.visible = false;
      this.lyricsText.visible = this.isPlaying;
      if (this.lyrics) this.lyrics.move(now);

      if (this.isPlaying) {
        this.cursorBeat = beat;
        if (this.chartRenderer && this.chartRenderer.seek) this.chartRenderer.seek(beat, { smooth: false });
        this.updateCursorPosition();
        this.updateInfoText();
        
        // Show hit effects when notes reach judge line
        this.showHitEffects(now, beat);
        
        this.metronome.update();
      }

      // Highlight selected notes
      const alpha = 0.8 + 0.2 * Math.sin(Date.now() * 0.01);
      this.getCurrentChartNotes().forEach(note => {
        if (note.sprite) note.sprite.alpha = 1;
        if (note.holdParts) {
          if (note.holdParts.bodySegments) note.holdParts.bodySegments.forEach(seg => seg.alpha = 1);
          note.holdParts.end.alpha = 1;
        }
      });
      this.selectedNotes.forEach(note => {
        if (note.sprite) note.sprite.alpha = alpha;
        if (note.holdParts) {
          if (note.holdParts.bodySegments) note.holdParts.bodySegments.forEach(seg => seg.alpha = alpha);
          note.holdParts.end.alpha = alpha;
        }
      });
    }
  }
  
  /**
   * Plays an explosion effect at a column when a mine is hit.
   * @param {number} column - Column where the mine exploded.
   */
  playExplosionEffect(column) {
    const receptor = this.chartRenderer.receptors[column];
    if (receptor && receptor.explosion) {
      game.tweens.removeFrom(receptor.explosion);
      
      receptor.explosion.visible = true;
      receptor.explosion.alpha = 1;

      game.add
        .tween(receptor.explosion)
        .to({ alpha: 0 }, 200, "Linear", true)
        .onComplete.add(() => {
          receptor.explosion.visible = false;
        });
    }
  }

  /**
   * Shows hit effects for notes reaching the judge line during playback.
   * @param {number} now - Current song time in seconds.
   * @param {number} beat - Current beat position.
   */
  showHitEffects(now, beat) {
    const notes = this.getCurrentChartNotes();

    notes.forEach(note => {
      if (!note.hitEffectShown && note.sec - now <= 0 && note.sec - now > -1) {
        this.playExplosionEffect(note.column);
        note.hitEffectShown = true;
      }
    });
  }
  
  /**
   * Leaves the editor and returns to the main menu.
   */
  exitEditor() {
    game.state.start("MainMenu");
  }

  /**
   * Cleans up editor resources and stores the song for later access.
   */
  shutdown() {
    if (this.fileInput) {
      this.fileInput.value = "";
      this.fileInput = null;
    }
    this.stopPlayback();
    this.abortPreview();
    if (this.bgPreviewVideo) {
      try { this.bgPreviewVideo.pause(); } catch (e) {}
      this.bgPreviewVideo = null;
    }
    if (this.bgPreviewElements) {
      Object.keys(this.bgPreviewElements).forEach(k => {
        const el = this.bgPreviewElements[k];
        if (el && el.pause) try { el.pause(); } catch (e) {}
      });
      this.bgPreviewElements = {};
    }
    if (this.menuBar) {
      this.menuBar.destroy();
      this.menuBar = null;
    }
    this.editorAudioCtx = null;
    this.audioBuffer = null;
    if (this.audio) {
      try { this.audio.pause(); } catch (e) {}
      this.audio.src = "";
      this.audio = null;
    }
    window.editorSongData = this.song;
  }
}
