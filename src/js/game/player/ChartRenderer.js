/**
 * @class ChartRenderer
 * @category Core Game Classes
 * @summary Renders notes, receptors, and chart elements
 * @constructor
 * @param {Phaser.Scene} scene - The Phaser game scene
 * @param {Object} song - Song data containing chart and metadata
 * @param {number} difficultyIndex - Index into the chart's difficulty array
 * @param {Object} options - Rendering and gameplay configuration options
 * @features
 * Falling and rising scroll direction rendering
 * Hold and roll note body rendering
 * Mine note animation and display
 * Beat line, speed change, and background change overlays
 * Object pooling for sprite reuse
 * @description
 * Handles all visual rendering of the chart during gameplay, including notes, receptors,
 * hold/roll bodies, mines, beat lines, and speed/background change indicators.
 * Supports both falling and rising scroll directions with configurable speed modifiers.
 * Manages sprite pooling and z-ordering for efficient rendering performance.
 * @example
 * // Creating a ChartRenderer for a song
 * const renderer = new ChartRenderer(scene, songData, 0, {
 *   scrollDirection: "falling",
 *   speedMod: "X-MOD",
 *   noteSpeedMultiplier: 1.5,
 *   enableBeatLines: true
 * });
 * // Render at current time
 * renderer.render(currentTime, currentBeat);
 */
class ChartRenderer {
  constructor(scene, song, difficultyIndex, options = {}) {
    this.scene = scene;
    
    this.load(song, difficultyIndex);

    this.options = {
      enableGameplayLogic: true,
      enableJudgement: true,
      enableInput: true,
      enableHealth: true,
      enableMissChecking: true,
      enableReceptors: true,
      enableBeatLines: false,
      enableChartBackground: false,
      chartBackgroundOpacity: 0.3,
      enableSpeedRendering: false,
      enableBGRendering: false,
      judgeLineYFalling: 112,
      judgeLineYRising: 30,
      speedMod: "X-MOD",
      scrollDirection: "falling",
      noteSpeedMultiplier: 1,
      noteColorOption: "NOTE",
      displayPosition: "center",
      parent: null,
      player: null,
      now: null,
      beat: null,
      ...options
    };
    
    this.player = this.options.player || this.scene.player;

    /** @type {string} Scroll direction: "falling" or "rising" */
    this.scrollDirection = this.options.scrollDirection || "falling";

    // Visual constants
    /** @type {number} Vertical pixel spacing between note rows */
    this.VERTICAL_SEPARATION = 1.25;
    this.SCREEN_CONSTANT = this.options.speedMod === "C-MOD" ? 240 / 60 : 1;
    /** @type {number} Base note speed multiplier including screen constant */
    this.NOTE_SPEED_MULTIPLIER = this.options.noteSpeedMultiplier + this.SCREEN_CONSTANT;
    /** @type {number} Y position of the judgement line */
    this.JUDGE_LINE = this.scrollDirection === "falling" ? this.options.judgeLineYFalling : this.options.judgeLineYRising;
    /** @type {number} Render direction: -1 for falling, 1 for rising */
    this.DIRECTION = this.scrollDirection === "falling" ? -1 : 1;
    /** @type {number} Width of each note column */
    this.COLUMN_SIZE = 20;
    /** @type {number} Gap between note columns */
    this.COLUMN_SEPARATION = 4;
    this.INACTIVE_COLOR = 0x888888;

    this.displayPosition = this.options.displayPosition;

    this.noteSpeedMultiplier = this.NOTE_SPEED_MULTIPLIER;

    this.speedMod = this.options.speedMod || "X-MOD";
    
    // Note color option (default to NOTE)
    this.noteColorOption = options.noteColorOption || options.noteColor || "NOTE";
    this.options.noteColorOption = this.noteColorOption;

    // Define color constants for spritesheet frames
    const COLORS = {
      // This is how spritesheet frames are colored
      // They are ordered like NOTE color pattern in StepMania
      RED: 0,      // 4th
      BLUE: 1,     // 8th
      PURPLE: 2,   // 12th
      YELLOW: 3,   // 16th
      PINK: 4,     // 24th
      ORANGE: 5,   // 32nd
      CYAN: 6,     // 48th
      GREEN: 7,    // 64th
      WHITE: 8,    // 96th
      SKYBLUE: 9,  // 128th
      OLIVE: 10,   // 192nd
      GRAY: 11     // Anything faster
    };
    
    // Color mappings for different options
    this.colorMappings = {
      NOTE: {
        4: COLORS.RED,
        8: COLORS.BLUE,
        12: COLORS.PURPLE,
        16: COLORS.YELLOW,
        24: COLORS.PINK,
        32: COLORS.ORANGE,
        48: COLORS.CYAN,
        64: COLORS.GREEN,
        96: COLORS.WHITE,
        128: COLORS.SKYBLUE,
        192: COLORS.OLIVE,
        default: COLORS.GRAY
      },
      VIVID: {
        // VIVID: Color cycle per beat (Yellow, Maroon, Blue, Cyan)
        4: COLORS.YELLOW,   // 4th - Yellow
        8: COLORS.RED,      // 8th - Maroon (using RED as closest)
        12: COLORS.BLUE,    // 12th - Blue
        16: COLORS.CYAN,    // 16th - Cyan
        24: COLORS.YELLOW,  // 24th - Yellow (cycle repeats)
        32: COLORS.RED,     // 32nd - Maroon
        48: COLORS.BLUE,    // 48th - Blue
        64: COLORS.CYAN,    // 64th - Cyan
        96: COLORS.YELLOW,  // 96th - Yellow
        128: COLORS.RED,    // 128th - Maroon
        192: COLORS.BLUE,   // 192nd - Blue
        default: COLORS.CYAN // Ultra-fast - Cyan
      },
      FLAT: {
        // FLAT: All notes same color as VIVID 4th notes (Yellow)
        4: COLORS.YELLOW,   // 4th - Yellow
        8: COLORS.YELLOW,   // 8th - Yellow
        12: COLORS.YELLOW,  // 12th - Yellow
        16: COLORS.YELLOW,  // 16th - Yellow
        24: COLORS.YELLOW,  // 24th - Yellow
        32: COLORS.YELLOW,  // 32nd - Yellow
        48: COLORS.YELLOW,  // 48th - Yellow
        64: COLORS.YELLOW,  // 64th - Yellow
        96: COLORS.YELLOW,  // 96th - Yellow
        128: COLORS.YELLOW, // 128th - Yellow
        192: COLORS.YELLOW, // 192nd - Yellow
        default: COLORS.YELLOW // Ultra-fast - Yellow
      },
      RAINBOW: {
        // RAINBOW: Orange, Blue, Purple/Pink with color reuse
        4: COLORS.ORANGE,   // 4th - Orange
        8: COLORS.BLUE,     // 8th - Blue
        12: COLORS.PINK,    // 12th - Purple/Pink
        16: COLORS.PINK,    // 16th - Purple/Pink
        24: COLORS.BLUE,    // 24th - Blue (reused)
        32: COLORS.ORANGE,  // 32nd - Orange (reused)
        48: COLORS.PINK,    // 48th - Purple/Pink
        64: COLORS.BLUE,    // 64th - Blue (reused)
        96: COLORS.PINK,    // 96th - Purple/Pink
        128: COLORS.ORANGE, // 128th - Orange (reused)
        192: COLORS.BLUE,   // 192nd - Blue (reused)
        default: COLORS.PINK // Ultra-fast - Purple/Pink
      }
    };
    
    // Groups for pooling
    this.backgroundGroup = new Phaser.Group(game);
    this.linesGroup = new Phaser.SpriteBatch(game);
    this.receptorsGroup = new Phaser.SpriteBatch(game);
    this.freezeBodyGroup = new Phaser.Group(game);
    this.freezeEndGroup = new Phaser.Group(game);
    this.notesGroup = this.options.enableGameplayLogic ? new Phaser.SpriteBatch(game) : new Phaser.Group(game);
    this.minesGroup = new Phaser.Group(game);
    this.explosionsGroup = new Phaser.SpriteBatch(game);
    this.tagsGroup = new Phaser.Group(game);
    
    // Add groups to parent if needed
    if (this.options.parent) {
      this.parent = this.options.parent;
      this.parent.addChild(this.backgroundGroup);
      this.parent.addChild(this.linesGroup);
      this.parent.addChild(this.receptorsGroup);
      this.parent.addChild(this.freezeBodyGroup);
      this.parent.addChild(this.freezeEndGroup);
      this.parent.addChild(this.notesGroup);
      this.parent.addChild(this.minesGroup);
      this.parent.addChild(this.explosionsGroup);
      this.parent.addChild(this.tagsGroup);
    }

    this.backgroundGraphics = game.add.graphics(0, 0);
    this.speedModGraphics = game.add.graphics(0, 0);
    this.bgChangeGraphics = game.add.graphics(0, 0);
    this.markerGraphics = game.add.graphics(0, 0);
    
    this.backgroundGroup.addChild(this.backgroundGraphics);
    this.backgroundGroup.addChild(this.speedModGraphics);
    this.backgroundGroup.addChild(this.bgChangeGraphics);
    this.backgroundGroup.addChild(this.markerGraphics);

    this.tags = {};
    
    /** @type {Array} Receptor sprites for each of the four columns */
    this.receptors = [];
    this.initialize();
  }
  
  /**
   * Loads a song's chart data for the given difficulty into the renderer.
   * Cleans up any previously pooled note sprites before reloading.
   * @param {Object} song - Song data containing chart and metadata
   * @param {number} difficultyIndex - Index into the chart's difficulty array
   */
  load(song, difficultyIndex) {
    if (this.notes) {
      this.notes.forEach(note => this.killNote(note, true));
      this.notesGroup?.removeAll(true);
    }
    this.song = song;
    this.difficultyIndex = difficultyIndex;
    this.chart = song.chart;
    /** @type {Object} The selected difficulty from the chart */
    this.difficulty = this.chart.difficulties[difficultyIndex];
    /** @type {Array} Note data for the selected difficulty */
    this.notes = this.chart.notes[this.difficulty.type + this.difficulty.rating];
    /** @type {Array} BPM change markers from the chart */
    this.bpmChanges = this.chart.bpmChanges;
    /** @type {Array} Stop events from the chart */
    this.stops = this.chart.stops;
    this.backgrounds = this.chart.backgrounds || [];
    this.markers = this.chart.markers || [];
  }
  
  /**
   * Destroys this renderer and returns a fresh instance for the given chart.
   * Used to rebuild the renderer with different chart data or options.
   * @param {Object} song - Song data to load
   * @param {number} difficultyIndex - Index into the chart's difficulty array
   * @param {Object} options - Rendering and gameplay configuration options
   * @returns {ChartRenderer} A new ChartRenderer instance
   */
  recreate(song, difficultyIndex, options) {
    this.destroy();
    
    return new ChartRenderer(this.scene, song || this.song, difficultyIndex || 0, options || this.options);
  }

  /**
   * Sets up receptor sprites, explosion effects, and the chart background.
   * Called once during construction to build the initial visual layout.
   */
  initialize() {
    const leftOffset = this.calculateLeftOffset();

    // Create receptors
    for (let i = 0; i < 4; i++) {
      const receptor = game.add.sprite(leftOffset + i * (this.COLUMN_SIZE + this.COLUMN_SEPARATION) + this.COLUMN_SIZE / 2, this.JUDGE_LINE, "receptor", 2);
      receptor.anchor.set(0.5);

      receptor.angle = {0: 90, 1: 0, 2: 180, 3: -90}[i];
      
      if (!this.options.enableReceptors) receptor.visible = false;

      if (this.options.enableInput) {
        receptor.inputEnabled = true;
        receptor.down = false;
      }

      receptor.animations.add("down", [2, 1, 0], 30, false);
      receptor.animations.add("up", [0, 1, 2], 30, false);

      // Add explosion effect for receptors
      const explosion = game.add.sprite(receptor.x, receptor.y, "explosion");
      explosion.anchor.set(0.5);
      explosion.angle = receptor.angle;
      explosion.visible = false;
      receptor.explosion = explosion;

      const duration = 50;
      explosion.visible = false;
      explosion.scale.setTo(1.5);
      game.add.tween(explosion.scale).to({ x: 2, y: 2 }, duration, "Linear", true).yoyo(true).repeat(-1);

      this.receptorsGroup.add(receptor);
      this.receptors.push(receptor);
    }
    
    // Draw background
    if (this.options.enableChartBackground) {
      this.backgroundGraphics.beginFill(0x000000, this.options.chartBackgroundOpacity);
      this.backgroundGraphics.drawRect(this.calculateLeftOffset() - 4, 0, this.calculateFullWidth() + 8, game.height);
      this.backgroundGraphics.endFill();
    }
    
    // Move to current time
    if (this.options.now && this.options.beat) {
      this.render(this.options.now, this.options.beat);
    }
  }

  /**
   * Computes the left X coordinate of the four-column playfield.
   * @returns {number} Left offset in pixels
   */
  calculateLeftOffset() {
    const totalWidth = 4 * this.COLUMN_SIZE + 3 * this.COLUMN_SEPARATION;
    if (this.displayPosition == "left") {
      return 8;
    } else if (this.displayPosition == "right") {
      return game.width - totalWidth - 8;
    } else {
      return (game.width - totalWidth) / 2;
    }
  }
  
  /**
   * Computes the total width of the four-column playfield.
   * @returns {number} Playfield width in pixels
   */
  calculateFullWidth() {
    return this.COLUMN_SIZE * 4 + this.COLUMN_SEPARATION * 3;
  }
  
  /**
   * Computes the horizontal center of the playfield.
   * @returns {number} Center X coordinate in pixels
   */
  calculateCenter() {
    return this.calculateLeftOffset() + this.calculateFullWidth() / 2;
  }

  /**
   * Resolves the note color frame for the note's beat division.
   * @param {Object} note - Note whose beat determines the color division
   * @returns {number} Spritesheet frame index for the note color
   */
  getNoteFrame(note) {
    const beat = note.beat;
    const colorMapping = this.colorMappings[this.noteColorOption];

    const divisions = Object.keys(colorMapping)
      .filter(key => key !== "default")
      .map(Number)
      .sort((a, b) => a - b);
      
    for (const division of divisions) {
      if (this.isBeatDivision(beat, division)) {
        return colorMapping[division];
      }
    }

    return colorMapping.default;
  }

  /**
   * Checks whether a beat position falls on a given division boundary.
   * @param {number} beat - Beat position to test
   * @param {number} division - Division count to test against
   * @returns {boolean} True when the beat is on the division boundary
   */
  isBeatDivision(beat, division) {
    const epsilon = 0.0001;
    const remainder = (beat * division) % 4;
    return Math.abs(remainder) < epsilon || Math.abs(remainder - 4) < epsilon;
  }

  /**
   * Computes the on-screen Y position of a note for the current scroll direction.
   * Also returns the past-scroll distance and hold body height for freeze notes.
   * @param {Object} note - The note to position
   * @param {number} now - Current time in seconds
   * @param {number} beat - Current beat position
   * @returns {Object} {pastSize, bodyHeight, yPos}
   */
  calculateVerticalPosition(note, now, beat) {
    let pastSize;
    let bodyHeight = 0;

    if (this.speedMod === "C-MOD") {
      const constantDeltaNote = note.sec - now;
      pastSize = constantDeltaNote * this.COLUMN_SIZE * this.VERTICAL_SEPARATION * this.noteSpeedMultiplier;

      if (note.beatLength) {
        const freezeDuration = note.secLength || (note.beatLength * 60) / this.getCurrentBPM(beat);
        bodyHeight = Math.max(this.COLUMN_SIZE, freezeDuration * this.COLUMN_SIZE * this.VERTICAL_SEPARATION * this.noteSpeedMultiplier);
      }
    } else {
      const deltaNote = note.beat - beat;
      pastSize = deltaNote * this.COLUMN_SIZE * this.VERTICAL_SEPARATION * this.noteSpeedMultiplier;

      if (note.beatLength) {
        bodyHeight = Math.max(this.COLUMN_SIZE, note.beatLength * this.COLUMN_SIZE * this.VERTICAL_SEPARATION * this.noteSpeedMultiplier);
      }
    }

    const yPos = this.scrollDirection === "falling" ? this.JUDGE_LINE - pastSize : this.JUDGE_LINE + pastSize;

    return { pastSize, bodyHeight, yPos };
  }

  /**
   * Returns the BPM in effect at the given beat position.
   * @param {number} beat - Beat position to look up
   * @returns {number} Current BPM value
   */
  getCurrentBPM(beat = 0) {
    if (!this.bpmChanges || this.bpmChanges.length === 0) return 120;
    
    let currentBPM = this.bpmChanges[0].bpm;
    for (let i = 1; i < this.bpmChanges.length; i++) {
      if (this.bpmChanges[i].beat <= beat) {
        currentBPM = this.bpmChanges[i].bpm;
      } else {
        break;
      }
    }
    return currentBPM;
  }

  /**
   * Finds the last BPM change marker at or before the given time or beat.
   * @param {number} time - Beat or second position to search
   * @param {string} valueType - Marker field to compare ("beat" or "sec")
   * @returns {Object|undefined} Matching BPM change marker
   */
  getLastBpm(time, valueType) {
    return this.bpmChanges.find((e, i, a) => i + 1 == a.length || a[i + 1][valueType] >= time);
  }

  /**
   * Converts a beat position to seconds, accounting for BPM changes and stops.
   * @param {number} beat - Beat position to convert
   * @returns {number} Time in seconds
   */
  beatToSec(beat) {
    if (!this.bpmChanges || this.bpmChanges.length === 0) return beat * 60 / 120;
    
    let b = this.getLastBpm(beat, "beat");
    let x = ((beat - b.beat) / b.bpm) * 60 + b.sec;
    let s = this.stops.filter(({ beat: i }) => i >= b.beat && i < beat).map(i => i.len);
    for (let i in s) x += s[i];
    return x;
  }

  /**
   * Converts a time in seconds to a beat position, accounting for stops.
   * @param {number} sec - Time in seconds to convert
   * @returns {number} Beat position
   */
  secToBeat(sec) {
    if (!this.bpmChanges || this.bpmChanges.length === 0) return sec * 120 / 60;
    
    let b = this.getLastBpm(sec, "sec");
    let s = this.stops.filter(({ sec: i }) => i >= b.sec && i < sec).map(i => (i.sec + i.len > sec ? sec - i.sec : i.len));
    for (let i in s) sec -= s[i];
    return ((sec - b.sec) * b.bpm) / 60 + b.beat;
  }
  
  /**
   * Main render entry point called each frame.
   * Dispatches to the falling or rising renderer and draws optional overlay elements.
   * @param {number} now - Current time in seconds
   * @param {number} beat - Current beat position
   */
  render(now, beat) {
    if (this.paused) return;
    const rBeat = this.getRenderBeat(beat);
    
    if (this.scrollDirection === "falling") {
      this.renderFalling(now, rBeat);
    } else {
      this.renderRising(now, rBeat);
    }

    if (this.options.enableBeatLines) {
      this.renderTimeLines(now, rBeat);
    }
    if (this.options.enableSpeedRendering) {
      this.renderSpeedChanges(now, rBeat);
    }
    if (this.options.enableBGRendering) {
      this.renderBGChanges(now, rBeat);
    }
    this.renderMarkers(now, rBeat);
    this.cleanupTags();
  }

  /**
   * Returns the current display beat, applying smooth scroll interpolation.
   * @param {number} beat - Target beat position
   * @returns {number} Beat to use for rendering
   */
  getRenderBeat(beat) {
    if (!this.smoothScroll || !this.smoothScroll.active) return beat;
    const s = this.smoothScroll;
    const nowMs = (typeof game !== 'undefined' && game.time) ? game.time.now : Date.now();
    const t = Math.max(0, Math.min(1, (nowMs - s.startTime) / s.duration));
    const eased = this._applyScrollEasing(t, s.ease);
    const value = s.from + (s.to - s.from) * eased;
    if (t >= 1) this.smoothScroll.active = false;
    return value;
  }

  /**
   * Resolves and evaluates a scroll easing function.
   * @param {number} t - Normalized progress from 0 to 1
   * @param {string|Function} ease - Easing name or custom function
   * @returns {number} Eased progress value
   */
  _applyScrollEasing(t, ease) {
    const Easing = (typeof Phaser !== 'undefined' && Phaser.Easing) ? Phaser.Easing : null;
    if (typeof ease === 'function') return ease(t);
    if (Easing && ease) {
      if (Easing[ease] && typeof Easing[ease].Out === 'function') return Easing[ease].Out(t);
      if (typeof ease === 'string' && ease.indexOf('.') !== -1) {
        const parts = ease.split('.');
        let fn = Easing;
        for (let i = 0; i < parts.length && fn; i++) fn = fn[parts[i]];
        if (typeof fn === 'function') return fn(t);
      }
    }
    return Easing && Easing.Bounce ? Easing.Bounce.Out(t) : t;
  }

  /**
   * Moves the renderer to a beat, optionally with smooth scroll animation.
   * @param {number} beat - Target beat position
   * @param {Object} [options] - Scroll options
   * @param {boolean} [options.smooth=false] - Animate the transition
   * @param {string|Function} [options.ease="Bounce"] - Easing name or function
   * @param {number} [options.duration=90] - Animation duration in milliseconds
   * @returns {number} Target beat position
   */
  seek(beat, options = {}) {
    const opts = options || {};
    const smooth = !!opts.smooth;
    const ease = opts.ease || 'Bounce';
    const duration = Math.max(0, typeof opts.duration === 'number' ? opts.duration : 90);
    const target = typeof beat === 'number' && isFinite(beat) ? beat : 0;

    if (!smooth || duration <= 0) {
      this.smoothScroll = { active: false, from: target, to: target, startTime: 0, duration: 0, ease };
      return target;
    }

    const from = (this.smoothScroll && this.smoothScroll.active) ? this.getRenderBeat(target) : target;
    const nowMs = (typeof game !== 'undefined' && game.time) ? game.time.now : Date.now();
    this.smoothScroll = { active: true, from, to: target, startTime: nowMs, duration, ease };
    return target;
  }

  /**
   * Renders all notes in a falling scroll direction with miss checking and z-ordering.
   * Called by render() when the scroll direction is set to "falling".
   * @param {number} now - Current time in seconds
   * @param {number} beat - Current beat position
   */
  renderFalling(now, beat) {
    const leftOffset = this.calculateLeftOffset();
    const notesToRender = [];

    this.notes.forEach(note => {
      let { pastSize, bodyHeight, yPos } = this.calculateVerticalPosition(note, now, beat);

      const x = leftOffset + note.column * (this.COLUMN_SIZE + this.COLUMN_SEPARATION);

      // Miss checking (only in gameplay)
      if (this.options.enableMissChecking && note.type !== "M" && note.type != "2" && note.type != "4" && !note.hit && !note.miss && yPos > game.height) {
        note.miss = true;
        if (this.options.enableGameplayLogic && this.player && this.player.processJudgement) {
          this.player.processJudgement(note, "miss", note.column);
        }
      }

      // Remove off-screen notes
      if (yPos < -this.COLUMN_SIZE || yPos > game.height + bodyHeight) {
        this.killNote(note);
        return;
      }

      if (note.type === "M") {
        this.renderMine(note, x, yPos);
      } else if (note.type === "2" || note.type === "4") {
        yPos = this.renderHoldNote(note, x, yPos, bodyHeight, now, beat, "falling");
      }

      if (note.type !== "M" && note.type !== "3") {
        this.renderArrow(note, x, yPos);
      }
      
      // Store for sorting
      notesToRender.push({note, yPos});
    });
    
    // Sort notes by Y position (falling: lowest Y first, rising: highest Y first)
    notesToRender.sort((a, b) => {
      if (this.scrollDirection === "falling") {
        return a.yPos - b.yPos; // Lowest Y first
      } else {
        return b.yPos - a.yPos; // Highest Y first
      }
    });
    
    // Reorder sprites based on sorted Y positions
    notesToRender.forEach((item, index) => {
      if (item.note.sprite) {
        this.notesGroup.bringToTop(item.note.sprite);
      }
      if (item.note.holdParts) {
        item.note.holdParts.bodySegments.forEach(seg => this.freezeBodyGroup.bringToTop(seg));
        this.freezeEndGroup.bringToTop(item.note.holdParts.end);
      }
    });
  }

  /**
   * Renders all notes in a rising scroll direction with miss checking and z-ordering.
   * Called by render() when the scroll direction is set to "rising".
   * @param {number} now - Current time in seconds
   * @param {number} beat - Current beat position
   */
  renderRising(now, beat) {
    const leftOffset = this.calculateLeftOffset();
    const notesToRender = [];

    this.notes.forEach(note => {
      let { pastSize, bodyHeight, yPos } = this.calculateVerticalPosition(note, now, beat);

      const x = leftOffset + note.column * (this.COLUMN_SIZE + this.COLUMN_SEPARATION);

      // Miss checking (only in gameplay)
      if (this.options.enableMissChecking && note.type !== "M" && note.type != "2" && note.type != "4" && !note.hit && !note.miss && yPos < -this.COLUMN_SIZE) {
        note.miss = true;
        if (this.options.enableGameplayLogic && this.player && this.player.processJudgement) {
          this.player.processJudgement(note, "miss", note.column);
        }
      }

      // Remove off-screen notes
      if (yPos > game.height + this.COLUMN_SIZE || yPos < -bodyHeight) {
        this.killNote(note);
        return;
      }

      if (note.type === "M") {
        this.renderMine(note, x, yPos);
      } else if (note.type === "2" || note.type === "4") {
        yPos = this.renderHoldNote(note, x, yPos, bodyHeight, now, beat, "rising");
      }

      if (note.type !== "M" && note.type !== "3") {
        this.renderArrow(note, x, yPos);
      }
      
      // Store for sorting
      notesToRender.push({note, yPos});
    });
    
    // Sort notes by Y position
    notesToRender.sort((a, b) => {
      if (this.scrollDirection === "falling") {
        return a.yPos - b.yPos;
      } else {
        return b.yPos - a.yPos;
      }
    });
    
    // Reorder sprites
    notesToRender.forEach((item, index) => {
      if (item.note.sprite) {
        this.notesGroup.bringToTop(item.note.sprite);
      }
      if (item.note.holdParts) {
        item.note.holdParts.bodySegments.forEach(seg => this.freezeBodyGroup.bringToTop(seg));
        this.freezeEndGroup.bringToTop(item.note.holdParts.end);
      }
    });
  }

  /**
   * Positions and animates a mine note's sprite at the given coordinates.
   * Reuses pooled sprites or creates new ones on demand.
   * @param {Object} note - The mine note to render
   * @param {number} x - X position
   * @param {number} yPos - Y position
   */
  renderMine(note, x, yPos) {
    if (!note.sprite) {
      note.sprite = this.minesGroup.getFirstDead() || (() => {
        const sprite = game.add.sprite(x, yPos, "mine");
        this.minesGroup.add(sprite);
        return sprite;
      })();
      note.sprite.reset(0, -32);
      note.sprite.animations.add("blink", [0, 1, 2, 3, 4, 5, 6, 7], 10, true);
      note.sprite.animations.play("blink");
    }
    note.sprite.anchor.set(0.5);
    note.sprite.x = x + this.COLUMN_SIZE / 2;
    note.sprite.y = yPos;
  }

  /**
   * Positions an arrow note's sprite, applying its color frame and column rotation.
   * Reuses pooled sprites or creates new ones on demand.
   * @param {Object} note - The arrow note to render
   * @param {number} x - X position
   * @param {number} yPos - Y position
   */
  renderArrow(note, x, yPos) {
    if (!note.sprite) {
      note.sprite = this.notesGroup.getFirstDead() || (() => {
        const sprite = game.add.sprite(0, 0);
        this.notesGroup.add(sprite);
        return sprite;
      })();
      note.sprite.reset(0, -32);
      note.sprite.loadTexture("arrows");
      note.sprite.frame = this.getNoteFrame(note);
      note.sprite.anchor.set(0.5);
      note.sprite.angle = {0: 90, 1: 0, 2: 180, 3: -90}[note.column];
    }
    note.sprite.x = x + this.COLUMN_SIZE / 2;
    note.sprite.y = yPos;
  }

  /**
   * Renders hold and roll note bodies and endpoints with active hold tracking.
   * Handles miss checking, active-state trimming, and tinting for holds.
   * @param {Object} note - The hold/roll note to render
   * @param {number} x - X position
   * @param {number} yPos - Base Y position
   * @param {number} bodyHeight - Full height of the hold body
   * @param {number} now - Current time in seconds
   * @param {number} beat - Current beat position
   * @param {string} direction - "falling" or "rising"
   * @returns {number} Adjusted Y position of the note arrow
   */
  renderHoldNote(note, x, yPos, bodyHeight, now, beat, direction) {
    const prefix = note.type === "2" ? "hold" : "roll";

    const createBodySegment = () => {
      const seg = game.add.sprite(-64, -64, `${prefix}_body`);
      seg.anchor.y = 0;
      seg.scale.y = direction === "rising" ? -1 : 1;
      this.freezeBodyGroup.add(seg);
      return seg;
    };

    if (!note.holdParts) {
      const getEnd = () => {
        const sprite = this.freezeEndGroup.getFirstDead() || (() => {
          const child = game.add.sprite(0, 0);
          if (direction === "rising") {
            child.scale.y = -1;
            child.anchor.y = 1;
          } else {
            child.anchor.y = 1;
          }
          this.freezeEndGroup.add(child);
          return child;
        })();
        sprite.reset(x, -64);
        sprite.loadTexture(`${prefix}_end`);
        return sprite;
      };

      note.holdParts = { bodySegments: [createBodySegment()], end: getEnd() };
      const bodyFrame = note.holdParts.bodySegments[0]._frame;
      note.holdParts.bodyTileW = (bodyFrame && bodyFrame.width) || this.COLUMN_SIZE;
      note.holdParts.bodyTileH = (bodyFrame && bodyFrame.height) || this.COLUMN_SIZE;
      note.holdActive = false;
    }

    const isActive = this.options.enableGameplayLogic && !note.finish && !note.miss && this.scene.activeHolds && this.scene.activeHolds[note.column]?.note === note && this.scene.activeHolds[note.column].active;

    let visibleHeightIsSet = typeof note.visibleHeight != "undefined";
    let visibleHeight = visibleHeightIsSet ? note.visibleHeight : bodyHeight;

    if (visibleHeight < 0) visibleHeight = 1;

    if (isActive && this.options.enableGameplayLogic) {
      if (direction === "falling") {
        const holdBottomY = yPos - bodyHeight;
        const judgeLineY = this.JUDGE_LINE;
        note.visibleHeight = Math.max(0, judgeLineY - holdBottomY);
        if (yPos > judgeLineY - this.COLUMN_SIZE / 2) yPos = judgeLineY;
      } else {
        const holdTopY = yPos + bodyHeight;
        const judgeLineY = this.JUDGE_LINE;
        note.visibleHeight = Math.max(0, holdTopY - judgeLineY);
        if (yPos < judgeLineY + this.COLUMN_SIZE / 2) yPos = judgeLineY;
      }
      note.active = true;
    } else if (this.options.enableGameplayLogic && typeof note.visibleHeight != "undefined") {
      if (direction === "falling") {
        yPos -= bodyHeight - note.visibleHeight;
      } else {
        yPos += bodyHeight - note.visibleHeight;
      }
      note.active = false;
    }

    // Miss checking for holds
    if (this.options.enableMissChecking && !note.miss && !note.holdActive) {
      if (direction === "falling" && yPos > this.JUDGE_LINE + this.COLUMN_SIZE) {
        note.miss = true;
        if (this.options.enableGameplayLogic && this.player && this.player.processJudgement) {
          this.player.processJudgement(note, "miss", note.column);
        }
      } else if (direction === "rising" && yPos < this.JUDGE_LINE - this.COLUMN_SIZE) {
        note.miss = true;
        if (this.options.enableGameplayLogic && this.player && this.player.processJudgement) {
          this.player.processJudgement(note, "miss", note.column);
        }
      }
    }

    let spritesVisible = !note.finish;
    let freezeYPos = Math.floor(yPos);
    let freezeHeight = Math.max(0, Math.floor(visibleHeight));

    const segments = note.holdParts.bodySegments;
    const tileW = note.holdParts.bodyTileW;
    const tileH = Math.max(1, note.holdParts.bodyTileH || this.COLUMN_SIZE);
    const needed = Math.max(1, Math.ceil(freezeHeight / tileH));

    while (segments.length < needed) {
      segments.push(createBodySegment());
    }

    const frame = isActive ? 1 : 0;
    const baseColor = note.type === "2" ? 0x00bb00 : 0x00eeee;
    const tint = note.miss ? this.INACTIVE_COLOR : baseColor;
    const alpha = note.miss ? 0.8 : 1;

    const farEnd = direction === "falling" ? (freezeYPos - freezeHeight) : (freezeYPos + freezeHeight);

    for (let i = 0; i < segments.length; i++) {
      const seg = segments[i];
      if (i >= needed || !spritesVisible || freezeHeight <= 0) {
        seg.visible = false;
        continue;
      }
      const h = Math.min(tileH, freezeHeight - i * tileH);
      seg.x = x;
      seg.y = direction === "falling" ? (farEnd + i * tileH) : (farEnd - i * tileH);
      seg.scale.y = direction === "rising" ? -1 : 1;
      seg.frame = frame;
      seg.crop(h < tileH ? new Phaser.Rectangle(0, 0, tileW, h) : null);
      seg.visible = true;
      seg.tint = tint;
      seg.alpha = alpha;
    }

    if (direction === "falling") {
      note.holdParts.end.y = freezeYPos - freezeHeight;
    } else {
      note.holdParts.end.y = freezeYPos + freezeHeight;
    }

    note.holdParts.end.visible = spritesVisible;
    if (note.sprite) {
      note.sprite.visible = !isActive && spritesVisible;
    }

    note.holdParts.end.frame = frame;
    note.holdParts.end.tint = tint;
    note.holdParts.end.alpha = alpha;

    return yPos;
  }

  /**
   * Renders beat division lines for the visible measures on screen.
   * Cleans up off-screen and stuck timeline sprite objects.
   * @param {number} now - Current time in seconds
   * @param {number} beat - Current beat position
   */
  renderTimeLines(now, beat) {
    const beatsPerMeasure = Account.settings.beatsPerMeasure || 4;
    const startMeasure = Math.floor(beat / beatsPerMeasure);
    const endMeasure = startMeasure + 8;

    const currentVisibleBeats = new Set();

    for (let measure = startMeasure; measure <= endMeasure; measure++) {
      const measureBeat = measure * beatsPerMeasure;
      this.updateTimeLine(measureBeat, 0.9, now, beat);
      currentVisibleBeats.add(measureBeat);

      for (let beatOffset = 1; beatOffset < beatsPerMeasure; beatOffset++) {
        const currentBeat = measureBeat + beatOffset;
        this.updateTimeLine(currentBeat, 0.35, now, beat);
        currentVisibleBeats.add(currentBeat);
      }
    }

    this.cleanupInvisibleLines(currentVisibleBeats);
    this.cleanupStuckLines();
  }
  
  /**
   * Draws BPM change and stop indicator lines with tags on the chart.
   * Redraws the speed-mod overlay graphics each time it is called.
   * @param {number} now - Current time in seconds
   * @param {number} beat - Current beat position
   */
  renderSpeedChanges(now, beat) {
    this.speedModGraphics.clear();
    
    const x = this.calculateLeftOffset();
    const width = this.calculateFullWidth();
    
    // Render BPM changes
    this.bpmChanges.forEach(bpmChange => {
      const y = this.getYPos(now, beat, bpmChange.beat);
      
      if (y >= -this.COLUMN_SIZE && y <= game.height + this.COLUMN_SIZE) {
        // BPM change line
        this.speedModGraphics.beginFill(0xFFFF00, 0.8);
        this.speedModGraphics.drawRect(x, y, width, 1);
        this.speedModGraphics.endFill();
        
        // BPM tag
        this.drawTag(bpmChange.beat, 'bpm', `${bpmChange.bpm}`, x + width + 2, y - 3, 0xFFFF00);
      } else {
        this.removeTag(bpmChange.beat, 'bpm');
      }
    });
    
    // Render stops
    this.stops.forEach(stop => {
      const y = this.getYPos(now, beat, stop.beat);
      
      if (y >= -this.COLUMN_SIZE && y <= game.height + this.COLUMN_SIZE) {
        // Stop line
        this.speedModGraphics.beginFill(0xFF0000, 0.8);
        this.speedModGraphics.drawRect(x, y, width, 1);
        this.speedModGraphics.endFill();
        
        // Stop tag
        this.drawTag(stop.beat, 'stop', `${stop.len.toFixed(2)}`, x + width + 2 + 16, y - 3, 0xFF0000);
      } else {
        this.removeTag(stop.beat, 'stop');
      }
    });
  }
  
  /**
   * Draws background change indicator lines with tags on the chart.
   * Redraws the background-change overlay graphics each time it is called.
   * @param {number} now - Current time in seconds
   * @param {number} beat - Current beat position
   */
  renderBGChanges(now, beat) {
    this.bgChangeGraphics.clear();
    
    const x = this.calculateLeftOffset();
    const width = this.calculateFullWidth();
    
    this.backgrounds.forEach(bgChange => {
      const y = this.getYPos(now, beat, bgChange.beat);
      
      if (y >= -this.COLUMN_SIZE && y <= game.height + this.COLUMN_SIZE) {
        // BG change line
        this.bgChangeGraphics.beginFill(0x00FF00, 0.8);
        this.bgChangeGraphics.drawRect(x, y, width, 1);
        this.bgChangeGraphics.endFill();
        
        // BG tag
        const fileName = bgChange.file ? bgChange.file.split('/').pop() : 'No file';
        this.drawTag(bgChange.beat, 'bg', 'BG', x + width + 2 + 16 + 16, y - 3, 0x00FF00);
      } else {
        this.removeTag(bgChange.beat, 'bg');
      }
    });
  }
  
  /**
   * Draws chart marker indicators beside the playfield.
   * @param {number} now - Current time in seconds
   * @param {number} beat - Current beat position
   */
  renderMarkers(now, beat) {
    if (!this.markerGraphics) return;
    this.markerGraphics.clear();
    const markers = (this.chart && this.chart.markers) || this.markers || [];
    if (!markers.length) return;
    const left = this.calculateLeftOffset();
    const size = 4;
    const color = 0x3399ff;
    markers.forEach(marker => {
      const y = this.getYPos(now, beat, marker.beat);
      if (y < -this.COLUMN_SIZE || y > game.height + this.COLUMN_SIZE) return;
      const sx = Math.round(left - size - 3);
      const sy = Math.round(y - size / 2);
      this.markerGraphics.beginFill(color, 1);
      this.markerGraphics.drawRect(sx, sy, size, size);
      this.markerGraphics.endFill();
      const cy = sy + Math.floor(size / 2);
      const cx = sx + Math.floor(size / 2);
      this.markerGraphics.lineStyle(1, color, 1);
      this.markerGraphics.moveTo(cx, cy);
      this.markerGraphics.lineTo(cx + size, cy);
    });
  }
  
  /**
   * Creates and registers a pooled text tag for a chart event.
   * @param {number} beat - Beat associated with the tag
   * @param {string} type - Tag type ("bpm", "stop", or "bg")
   * @param {number} x - Tag X position
   * @param {number} y - Tag Y position
   */
  createTag(beat, type, x, y) {
    const existingChild = this.tagsGroup.getFirstDead();

    const tagText = existingChild || new Text(x, y, "---", FONTS.tiny_default, this.tagsGroup);
    
    if (!tagText.alive) tagText.revive();
    
    this.tags[`${type}_${beat}`] = { beat, text: '', type, color: 0xFFFFFF, x, y, tagText };
  }
  
  /**
   * Removes and pools a chart event tag.
   * @param {number} beat - Beat associated with the tag
   * @param {string} type - Tag type
   */
  removeTag(beat, type) {
    const tag = this.tags[`${type}_${beat}`];
    
    if (tag) {
      tag.tagText.kill();
      this.tags[`${type}_${beat}`] = null;
      delete this.tags[`${type}_${beat}`];
    }
  }
  
  /**
   * Creates or updates the visible text and color for a chart event tag.
   * @param {number} beat - Beat associated with the tag
   * @param {string} type - Tag type
   * @param {string} text - Display text
   * @param {number} x - Tag X position
   * @param {number} y - Tag Y position
   * @param {number} color - Tint color
   */
  drawTag(beat, type, text, x, y, color) {
    const existingTag = this.tags[`${type}_${beat}`];
    
    if (existingTag) {
      existingTag.x = x;
      existingTag.y = y;
      existingTag.tagText.x = x;
      existingTag.tagText.y = y;
      
      if (existingTag.text != text) existingTag.tagText.write(text);
      if (existingTag.color != color) existingTag.tagText.tint = color;
      
      existingTag.text = text;
      existingTag.color = color;
    } else {
      this.createTag(beat, type, x, y);
    }
  }

  /**
   * Kills or destroys a note's pooled sprites and clears its sprite references.
   * @param {Object} note - Note whose visuals should be released
   * @param {boolean} [forever=false] - Destroy instead of kill when true
   */
  killNote(note, forever) {
    if (note.sprite) {
      if (forever) {
        note.sprite.destroy();
      } else {
        note.sprite.kill();
      }
      note.sprite = null;
    }
    if (note.holdParts) {
      if (note.holdParts.bodySegments) {
        note.holdParts.bodySegments.forEach(seg => seg.destroy());
      }
      if (forever) {
        note.holdParts.end.destroy();
      } else {
        note.holdParts.end.kill();
      }
      note.holdParts = null;
    }
  }
  
  /**
   * Removes tags whose backing BPM change, stop, or background no longer exists.
   */
  cleanupTags() {
    // Cleanup tags that lost their purpose
    Object.entries(this.tags).forEach(tag => {
      let shouldRemove = true;
      
      switch (tag.type) {
        case "bpm":
          this.bpmChanges.forEach(bpmChange => {
            if (bpmChange.beat === tag.beat) {
              shouldRemove = false;
            }
          });
          break;
        case "stop":
          this.stops.forEach(stop => {
            if (stop.beat === tag.beat) {
              shouldRemove = false;
            }
          });
          break;
        case "bg":
          this.backgrounds.forEach(bg => {
            if (bg.beat === bg.beat) {
              shouldRemove = false;
            }
          });
          break;
      }
      
      if (shouldRemove) this.removeTag(tag.beat, tag.type)
    });
  }
  
  /**
   * Computes the left X coordinate of a note's column.
   * @param {Object} note - Note whose column determines the position
   * @returns {number} Column X coordinate in pixels
   */
  getXPos(note) {
    return this.calculateLeftOffset() + note.column * (this.COLUMN_SIZE + this.COLUMN_SEPARATION);
  }
  
  /**
   * Computes the screen Y position for a target beat at the current time.
   * @param {number} now - Current time in seconds
   * @param {number} beat - Current beat position
   * @param {number} targetBeat - Beat whose Y position is requested
   * @returns {number} Y coordinate in pixels
   */
  getYPos(now, beat, targetBeat) {
    let yPos;
    
    if (this.speedMod === "C-MOD") {
      const targetSec = this.beatToSec(targetBeat);
      const constantDeltaNote = targetSec - now;
      const pastSize = constantDeltaNote * this.COLUMN_SIZE * this.VERTICAL_SEPARATION * this.noteSpeedMultiplier;
      yPos = this.scrollDirection === "falling" ? this.JUDGE_LINE - pastSize : this.JUDGE_LINE + pastSize;
    } else {
      const deltaBeat = targetBeat - beat;
      const pastSize = deltaBeat * this.COLUMN_SIZE * this.VERTICAL_SEPARATION * this.noteSpeedMultiplier;
      yPos = this.scrollDirection === "falling" ? this.JUDGE_LINE - pastSize : this.JUDGE_LINE + pastSize;
    }
    
    return yPos;
  }

  /**
   * Updates or creates a timeline sprite for a target beat when visible.
   * @param {number} targetBeat - Beat represented by the line
   * @param {number} alpha - Line opacity
   * @param {number} now - Current time in seconds
   * @param {number} beat - Current beat position
   * @returns {Phaser.Sprite|null} The visible line, or null when off-screen
   */
  updateTimeLine(targetBeat, alpha, now, beat) {
    let yPos = this.getYPos(now, beat, targetBeat);

    const isVisible = yPos >= -this.COLUMN_SIZE && yPos <= game.height + this.COLUMN_SIZE;

    if (isVisible) {
      let line = this.findLineForBeat(targetBeat);

      if (!line) {
        line = this.createLine(yPos, alpha);
        if (line) {
          line.targetBeat = targetBeat;
        }
      } else {
        line.y = yPos;
        line.alpha = alpha;
        line.revive();
      }
      
      line.lastUpdateTime = game.time.now;

      return line;
    }

    return null;
  }

  /**
   * Finds an active timeline sprite associated with a target beat.
   * @param {number} targetBeat - Beat to search for
   * @returns {Phaser.Sprite|null} Matching line, or null when absent
   */
  findLineForBeat(targetBeat) {
    const aliveLines = this.linesGroup.getAll("alive", true);

    for (let i = 0; i < aliveLines.length; i++) {
      const line = aliveLines[i];
      if (line.targetBeat === targetBeat) {
        return line;
      }
    }

    return null;
  }

  /**
   * Spawns and animates an explosion effect at the matching receptor position.
   * Uses normal or mine explosion textures depending on the type requested.
   * @param {Object} note - The note that triggered the explosion
   * @param {string} type - "normal" or "mine" explosion texture
   */
  createExplosion(note, type = "normal") {
    const receptor = this.receptors[note.column];

    const existingChild = this.explosionsGroup.getFirstDead();

    const explosion = existingChild || (() => {
      const child = game.add.sprite(-64, -64);
      child.anchor.set(0.5);
      this.explosionsGroup.add(child);
      return child;
    })();

    explosion.loadTexture(type == "normal" ? "explosion" : "mineexplosion");
    explosion.reset(receptor.x, receptor.y);
    explosion.alpha = 1;
    explosion.scale.set(1);
    explosion.angle = receptor.angle;

    const duration = 200;
    game.add.tween(explosion.scale).to({ x: 2, y: 2 }, duration, "Linear", true);
    game.add
      .tween(explosion)
      .to({ alpha: 0 }, duration, "Linear", true)
      .onComplete.add(() => explosion.kill());
  }

  /**
   * Shows or hides the active-hold explosion glow on a receptor.
   * @param {number} column - Column index whose receptor glow to toggle
   * @param {boolean} visible - Whether the glow should be visible
   */
  toggleHoldExplosion(column, visible) {
    const explosion = this.receptors[column].explosion;
    explosion.visible = visible;
    if (visible) {
      explosion.bringToTop();
    }
  }

  /**
   * Kills every active timeline line.
   */
  cleanupAllLines() {
    const aliveLines = this.linesGroup.getAll("alive", true);

    for (let i = 0; i < aliveLines.length; i++) {
      const line = aliveLines[i];
      line.kill();
    }
  }

  /**
   * Kills timeline lines that are outside the visible screen bounds.
   * @param {Set<number>} currentVisibleBeats - Visible beat set from the current frame
   */
  cleanupInvisibleLines(currentVisibleBeats) {
    const aliveLines = this.linesGroup.getAll("alive", true);

    for (let i = 0; i < aliveLines.length; i++) {
      const line = aliveLines[i];
      const buffer = this.COLUMN_SIZE * 2;
      const isOffScreen = line.y < -buffer || line.y > game.height + buffer;

      if (isOffScreen) {
        line.kill();
      }
    }
  }
  
  /**
   * Kills timeline lines that have not been updated recently.
   */
  cleanupStuckLines() {
    const aliveLines = this.linesGroup.getAll("alive", true);

    for (let i = 0; i < aliveLines.length; i++) {
      const line = aliveLines[i];
      if (game.time.now - line.lastUpdateTime > 60) {
        line.kill();
      }
    }
  }

  /**
   * Creates or revives a pooled timeline line sprite.
   * @param {number} y - Initial Y position
   * @param {number} alpha - Line opacity
   * @returns {Phaser.Sprite} The timeline sprite
   */
  createLine(y, alpha) {
    const existingChild = this.linesGroup.getFirstDead();

    const line = existingChild || (() => {
      const bmd = game.add.bitmapData(1, 1);
      bmd.fill(255, 255, 255);
      const child = game.add.sprite(this.calculateLeftOffset(), y, bmd);
      child.width = this.calculateFullWidth();
      this.linesGroup.add(child);
      return child;
    })();

    line.y = y;
    line.alpha = alpha;
    line.revive();

    return line;
  }

  /**
   * Destroys all sprite groups and graphics used for rendering the chart.
   */
  destroy() {
    this.linesGroup.destroy(true);
    this.receptorsGroup.destroy(true);
    this.freezeBodyGroup.destroy(true);
    this.freezeEndGroup.destroy(true);
    this.notesGroup.destroy(true);
    this.minesGroup.destroy(true);
    this.explosionsGroup.destroy(true);
    this.tagsGroup.destroy(true);
    this.speedModGraphics.destroy();
    this.bgChangeGraphics.destroy();
  }
}
