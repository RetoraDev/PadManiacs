/**
 * @class Player
 * @category Core Game Classes
 * @summary Handles all gameplay logic including note processing and scoring
 * @constructor
 * @param {Phaser.Scene} scene - The Phaser game scene this player belongs to
 * @param {string} playerSide - Player position: "center", "left", or "right"
 * @param {Object} settings - Gameplay configuration overrides
 * @features
 * Note input processing and judgement evaluation
 * Score, combo, health, and accuracy tracking
 * Hold and roll note management
 * Skill system integration
 * @description
 * Core gameplay class that processes player input, evaluates timing judgements against chart notes,
 * and manages all runtime game state including scoring, health, combo, and accuracy.
 * Delegates visual rendering to ChartRenderer while handling the logic layer of gameplay.
 * Serves as the base class for FirstPlayer and SecondPlayer.
 * @example
 * // Creating a Player instance directly
 * const player = new Player(game.state.getCurrentState(), "left", {
 *   speedMod: "C-MOD",
 *   scrollDirection: "falling",
 *   noteSpeedMult: 1.5
 * });
 * player.update();
 * console.log(player.score, player.combo, player.accuracy);
 */
class Player {
  constructor(scene, playerSide = "center", settings = {}) {
    /** @type {Object} The gameplay scene this player belongs to */
    this.scene = scene;
    /** @type {string} Lane position of this player ("center", "left" or "right") */
    this.playerSide = playerSide; // "center", "left", or "right"
    
    /** @type {Object} Gamepad assigned to this player */
    this.gamepad = gamepad1;
    
    /** @type {Object} HUD container this player renders into */
    this.hud = scene.hud;
    
    // Use ChartRenderer for rendering
    /** @type {ChartRenderer} Handles all visual chart rendering */
    this.renderer = new ChartRenderer(scene, JSON.parse(JSON.stringify(scene.song)), scene.song.difficultyIndex || scene.difficultyIndex, {
      enableGameplayLogic: true,
      enableJudgement: true,
      enableInput: true,
      enableHealth: true,
      enableMissChecking: true,
      enableBeatLines: Account.settings.beatLines || false,
      enableChartBackground: Account.settings.enableChartBackground || false,
      chartBackgroundOpacity: Account.settings.chartBackgroundOpacity || 0.3,
      speedMod: settings.speedMod || Account.settings.speedMod,
      scrollDirection: settings.scrollDirection || Account.settings.scrollDirection,
      noteSpeedMultiplier: settings.noteSpeedMult || Account.settings.noteSpeedMult,
      noteColorOption: settings.noteColorOption || Account.settings.noteColorOption || "NOTE",
      displayPosition: playerSide,
      parent: settings.parent || null,
      player: this
    });
    
    // Copy references from renderer
    
    /** @type {Array} Chart note data for this difficulty */
    this.notes = this.renderer.notes;
    /** @type {Array} BPM change markers from the chart */
    this.bpmChanges = this.renderer.bpmChanges;
    /** @type {Array} Stop events from the chart */
    this.stops = this.renderer.stops;

    /** @type {boolean} Whether AI auto-play is active */
    this.autoplay = settings.autoplay || scene.autoplay;
    /** @type {Set} Hold notes being held by the autoplay AI */
    this.autoplayActiveHolds = new Set();

    // Gamepad keymap
    /** @type {Object} Mapping of action names to column indices */
    this.keymap = {
      left: 0,
      down: 1,
      up: 2,
      right: 3,
      a: 3,
      b: 2
    };

    // Game state
    /** @type {Array<boolean>} Current press state for each column */
    this.inputStates = [false, false, false, false];
    /** @type {Array<boolean>} Press state for each column on the previous frame */
    this.lastInputStates = [false, false, false, false];
    /** @type {Object} Active hold notes keyed by column index */
    this.activeHolds = {};
    /** @type {Set} Columns currently being held */
    this.heldColumns = new Set();
    /** @type {Array} History of all judgements received */
    this.judgementHistory = [];
    /** @type {Array} Last checked beat for each column */
    this.lastNoteCheckBeats = [null, null, null, null];
    /** @type {number} Current accumulated score */
    this.score = 0;
    /** @type {number} Current consecutive hit streak */
    this.combo = 0;
    /** @type {number} Highest combo achieved this game */
    this.maxCombo = 0;
    /** @type {number} Maximum health capacity */
    this.maxHealth = 100;
    /** @type {number} Current player health */
    this.health = this.maxHealth;
    /** @type {number} Health value before the latest change */
    this.previousHealth = this.health;
    /** @type {Array} Record of timing measurements for each judgement */
    this.timingStory = [];

    // Game constants
    /** @type {number} Seconds of leeway tolerated for hold notes */
    this.HOLD_FORGIVENESS = 0.3;
    /** @type {number} Seconds of leeway tolerated for roll notes */
    this.ROLL_FORGIVENESS = 0.3;
    /** @type {number} Interval between required roll taps in seconds */
    this.ROLL_REQUIRED_INTERVALS = 0.5;
    
    // Accuracy tracking
    /** @type {Object} Count of each judgement type received */
    this.judgementCounts = {
      marvelous: 0,
      perfect: 0,
      great: 0,
      good: 0,
      boo: 0,
      miss: 0
    };
    /** @type {number} Total note count for accuracy calculation */
    this.totalNotes = 0;
    /** @type {number} Current accuracy percentage (0-100) */
    this.accuracy = 0;
    /** @type {boolean} Whether the game has ended */
    this.gameOver = false;
    
    // Skill system
    /** @type {Object} Reference to the active skill system */
    this.skillSystem = this.scene.skillSystem;
    /** @type {number} Consecutive marvelous/perfect hits */
    this.perfectStreak = 0;
    /** @type {boolean} Whether the combo shield skill is active */
    this.comboShieldActive = false;
    this.skillSystem.onHealthRegen = amount => this.onSkillHpRegen(amount);
    this.skillSystem.onComboShield = () => this.onComboShield();
    
    // Calculate total notes for accuracy
    this.calculateTotalNotes();
    
    // Copy receptors from renderer
    /** @type {Array} Receptor sprites for each column */
    this.receptors = this.renderer.receptors;
    
    // Initialize receptors touch interactivity
    for (let i = 0; i < 4; i++) {
      const receptor = this.receptors[i];
      
      receptor.inputEnabled = true;
      receptor.events.onInputDown.add(() => this.handleInput(i, true));
      receptor.events.onInputUp.add(() => this.handleInput(i, false));
    };
    
    const judgementText = this.playerSide == 'right' ? this.scene.p2JudgementText : (this.scene.judgementText || this.scene.p1JudgementText);
    const comboText = this.playerSide == 'right' ? this.scene.p2ComboText : (this.scene.comboText || this.scene.p1ComboText);
    const scoreText = this.playerSide == 'right' ? this.scene.p2ScoreText : (this.scene.scoreText || this.scene.p1ScoreText);
    const healthText = this.playerSide == 'right' ? this.scene.p2HealthText : (this.scene.healthText || this.scene.p1HealthText);
    const lifebarStart = this.playerSide == 'right' ? this.scene.p2LifebarStart : (this.scene.lifebarStart || this.scene.p1LifebarStart);
    const lifebarMiddle = this.playerSide == 'right' ? this.scene.p2LifebarMiddle : (this.scene.lifebarMiddle || this.scene.p1LifebarMiddle);
    const lifebarEnd = this.playerSide == 'right' ? this.scene.p2LifebarEnd : (this.scene.lifebarEnd || this.scene.p1LifebarEnd);
    const accuracyBar = this.playerSide == 'right' ? this.scene.p2AccuracyBar : (this.scene.accuracyBar || this.scene.p1AccuracyBar);
    
    // Get UI elements or create placeholders 
    /** @type {Object} Sprite that displays the last judgement result */
    this.judgementText = judgementText || new Text(-100, -100, "");
    /** @type {Object} Text showing the current combo count */
    this.comboText = comboText || new Text(-100, -100, "");
    /** @type {Object} Text showing the current score */
    this.scoreText = scoreText || new Text(-100, -100, "");
    /** @type {Object} Text showing the current health */
    this.healthText = healthText || new Text(-100, -100, "");
    /** @type {Object} Left anchor sprite of the lifebar */
    this.lifebarStart = lifebarStart || game.add.sprite();
    /** @type {Object} Stretching middle sprite of the lifebar */
    this.lifebarMiddle = lifebarMiddle || game.add.sprite();
    /** @type {Object} Right anchor sprite of the lifebar */
    this.lifebarEnd = lifebarEnd || game.add.sprite();
    /** @type {Object} Accuracy bar sprite */
    this.accuracyBar = accuracyBar || game.add.sprite();
    
    this.updateAccuracy();

    // Define constants
    /** @type {number} X position of the health bar */
    this.HEALTH_X = this.lifebarStart.x;
    /** @type {number} Width of the variable area of the health bar */
    this.HEALTH_WIDTH = 145; // Width of the variable area of the health bar
    /** @type {number} Width of the accuracy bar */
    this.ACCURACY_BAR_WIDTH = 187;
  }
  
  /**
   * Counts the total number of hittable notes in the chart for accuracy calculation.
   * Called once during initialization to set the baseline for accuracy scoring.
   */
  calculateTotalNotes() {
    const noteValues = {
      "1": 1,
      "2": 2,
      "4": 2,
      "M": 0
    };
    this.totalNotes = 0;
    this.notes.forEach(note => {
      const value = noteValues[note.type] || 0;
      this.totalNotes += value;
    });
  }
  
  /**
   * Calculates the horizontal offset that centers the four note columns in the play area.
   * @returns {number} Left offset in pixels
   */
  calculateLeftOffset() {
    const totalWidth = 4 * this.COLUMN_SIZE + 3 * this.COLUMN_SEPARATION;
    return (192 - totalWidth) / 2;
  }
  
  /**
   * Finds the nearest unhit note in a given column within a time range.
   * Used by input handling and auto-play to identify which note to judge.
   * @param {number} column - Column index (0-3)
   * @param {number} beat - Current beat position
   * @param {Array<string>} noteTypes - Note types to search for
   * @param {number} searchRangeSeconds - Search window in seconds
   * @returns {Object|null} Closest matching note or null
   */
  findClosestNote(column, beat, noteTypes = ["1", "2"], searchRangeSeconds = 0.5) {
    const now = this.renderer.beatToSec(beat);
        
    const candidateNotes = [];
    
    for (const note of this.notes) {
      if (
        note.column < 0 || note.column == column &&
        noteTypes.includes(note.type) &&
        note.sec - now <= searchRangeSeconds / 2 &&
        note.sec - now > - searchRangeSeconds / 2
      ) {
        candidateNotes.push(note);
      }
    };
    
    if (candidateNotes.length === 0) return null;
    
    // Find closest by time, not beats
    return candidateNotes.reduce((closest, current) => {
      const currentTimeDelta = Math.abs(current.sec - now);
      const closestTimeDelta = Math.abs(closest.sec - now);
      return currentTimeDelta < closestTimeDelta ? current : closest;
    });
  }
  
  /**
   * Legacy beat-based implementation of findClosestNote.
   * @deprecated Use findClosestNote instead
   * @param {number} column - Column index (0-3)
   * @param {number} beat - Current beat position
   * @param {Array<string>} noteTypes - Note types to search for
   * @param {number} [searchRangeSeconds=0.5] - Search window in seconds
   * @returns {Object|null} Closest matching note or null
   */
  findClosestNoteOld(column, beat, noteTypes, searchRangeSeconds = 0.5) {
    // Convert search range from seconds to beats for initial filtering
    const currentTime = this.scene.getCurrentTime().now;
    const searchRangeBeats = searchRangeSeconds * (this.getCurrentBPM(beat) / 60);
    
    const candidateNotes = this.notes.filter(n => 
      !n.hit && 
      column === -1 || n.column === column && 
      noteTypes.includes(n.type) && 
      Math.abs(n.beat - beat) <= searchRangeBeats
    );
  
    if (candidateNotes.length === 0) return null;
  
    // Find closest by time, not beats
    return candidateNotes.reduce((closest, current) => {
      const currentTimeDelta = Math.abs(current.sec - currentTime);
      const closestTimeDelta = Math.abs(closest.sec - currentTime);
      return currentTimeDelta < closestTimeDelta ? current : closest;
    });
  }
  
  /**
   * Finds a past note that might not be detected by Autoplay logic.
   * Used by autoplay to avoid leaving hit past notes unhit
   * @param {number} column - Column index (0-3)
   * @param {number} beat - Current beat position
   * @param {Array<string>} noteTypes - Note types to search for
   * @returns {Object|null} Closest matching note or null
   */
  findPastNote(column, beat, noteTypes) {
    const candidateNotes = [];
    
    for (const note of this.notes) {
      if (
        note.column < 0 || note.column == column &&
        noteTypes.includes(note.type) &&
        note.beat <= beat &&
        !note.hit
      ) {
        candidateNotes.push(note);
      }
    };
    
    if (candidateNotes.length === 0) return null;
    
    // Find closest by beat
    return candidateNotes.reduce((closest, current) => {
      const currentTimeDelta = Math.abs(current.beat - beat);
      const closestTimeDelta = Math.abs(closest.beat - beat);
      return currentTimeDelta < closestTimeDelta ? current : closest;
    });
  }
  
  /**
   * Find all notes of specified types within judge window
   * This method is actually unused.
   * @param {number} column - Column index (0-3)
   * @param {number} beat - Current beat position
   * @param {Array<string>} noteTypes - Note types to search for
   * @param {number} judgeWindow - The search window in seconds
   */
  findNotesInJudgeWindow(column, beat, noteTypes, judgeWindow) {
    // Find all notes of specified types within judge window
    return this.notes.filter(n => 
      !n.hit && 
      n.column === column && 
      noteTypes.includes(n.type) && 
      Math.abs(n.sec - sec) <= judgeWindow
    );
  }

  /**
   * Checks if a note falls within the judgement window and triggers the callback.
   * Prevents double-judging the same note by tracking last checked beats per column.
   * @param {Object} note - The note to check
   * @param {number} currentTime - Current playback time in seconds
   * @param {number} column - Column index
   * @param {Function} callback - Called with (note, timeDelta) if within window
   * @returns {boolean} Whether the note was processed
   */
  processNoteIfInWindow(note, currentTime, column, callback) {
    // Calculate time delta in seconds
    const noteTime = note.sec;
    const timeDelta = noteTime - currentTime;
    
    // Convert judge window to seconds for comparison
    const maxWindowSeconds = this.scene.JUDGE_WINDOWS.boo / 1000;
    
    if (Math.abs(timeDelta) <= maxWindowSeconds && this.lastNoteCheckBeats[column] !== note.beat) {
      callback(note, timeDelta);
      this.lastNoteCheckBeats[column] = note.beat;
      this.vibrate(REGULAR_VIBRATION_INTENSITY);
      return true;
    }
    return false;
  }

  /**
   * AI auto-play logic that simulates perfect inputs for all notes.
   * Processes regular notes and holds automatically each frame when enabled.
   */
  autoPlay() {
    if (!this.scene.startTime || this.scene.isPaused) return;
    
    const { now, beat } = this.scene.getCurrentTime();
    
    const SEARCH_TIME_LONG = this.renderer.beatToSec(1/24);
    const SEARCH_TIME_SHORT = this.renderer.beatToSec(1/32);
    
    for (let column = 0; column < 4; column++) {
      // Process freezes for auto-play
      const processFreezes = () => {
        const holdNote = this.findPastNote(column, beat, ["2", "4"]);
        
        if (holdNote && !this.autoplayActiveHolds.has(column)) {
          const delta = holdNote.beat - beat;
          
          if (delta <= 0 && !this.inputStates[column]) {
            // Start hold
            this.handleInput(column, true);
            this.autoplayActiveHolds.add(column);
          }
        }
        
        // Check if we should release completed holds
        const activeHold = this.activeHolds[column];
        if (activeHold && activeHold.progress >= activeHold.note.secLength) {
          this.handleInput(column, false);
          this.autoplayActiveHolds.delete(column);
        }
      };
      
      // Process regular notes
      const processRegularNotes = () => {
        const closestNote = this.findClosestNote(column, beat, ["1"], SEARCH_TIME_LONG)
                            || this.findPastNote(column, beat, ["1"]);
        
        if (closestNote && !this.autoplayActiveHolds.has(column)) {
          const delta = closestNote.beat - beat;
          
          // Check if note is within window
          if (delta <= 0 && !this.inputStates[column]) {
            // Simulate perfect input immediately
            this.handleInput(column, true);
            game.time.events.add(0, () => this.handleInput(column, false));
          }
        }
      };
      
      processFreezes();
      processRegularNotes();
    }
    
    // Clean up any holds that are no longer active but we think they are
    for (let column of this.autoplayActiveHolds) {
      const activeHold = this.activeHolds[column];
      if (!activeHold || activeHold.note.hit) {
        this.handleInput(column, false);
        this.autoplayActiveHolds.delete(column);
      }
    }
  }

  /**
   * Core input handler that processes key press and release events.
   * Routes to regular note checking, hold start/release, and roll tapping logic.
   * @param {number} column - Column index (0-3)
   * @param {boolean} isKeyDown - True for key press, false for release
   */
  // Input handling
  handleInput(column, isKeyDown) {
    if (!this.scene.startTime || this.scene.isPaused) return;
  
    const { now, beat } = this.scene.getCurrentTime();
    const hold = this.activeHolds[column];
  
    // Update input state
    this.inputStates[column] = isKeyDown;
  
    // Handle key down events
    if (isKeyDown) {
      this.heldColumns.add(column);
  
      // Reactivate inactive holds within forgiveness window
      const holdForgiveness = this.getHoldForgiveness();
      
      // Handle hold note reactivation forgiveness
      if (hold && hold.note.type === "2" && hold.inactive) {
        if (now - hold.lastRelease < this.HOLD_FORGIVENESS) {
          if (isKeyDown) {
            hold.active = true;
            hold.inactive = false;
            hold.lastPress = now;
            this.toggleHoldExplosion(column, true);
          }
        }
      }
      
      // Handle roll note tapping
      if (hold && hold.note.type === "4") {
        hold.tapped++;
        hold.lastTap = now;
        hold.active = true;
        hold.inactive = false;
        this.toggleHoldExplosion(column, true);
        this.vibrate(WEAK_VIBRATION_INTENSITY);
      }
  
      // Check for new holds and regular notes
      const regularNoteHit = this.checkRegularNotes(column, now, beat);
      if (!hold && !regularNoteHit) this.checkHoldStart(column, now, beat);
    }
    // Handle key up events
    else {
      this.heldColumns.delete(column);
      this.checkHoldRelease(column, now);
    }
  }
  
  /**
   * Checks if a regular tap note was hit within the judgement window.
   * @param {number} column - Column index
   * @param {number} now - Current time in seconds
   * @param {number} beat - Current beat position
   * @returns {boolean} Whether a note was hit
   */
  checkRegularNotes(column, now, beat) {
    const closestNote = this.findClosestNote(column, beat, ["1"]);
    
    if (closestNote) {
      return this.processNoteIfInWindow(closestNote, now, column, (note, timeDelta) => {
        const judgement = this.getJudgement(timeDelta);
  
        this.createExplosion(note);
        note.sprite?.destroy();
        !note.hit && this.processJudgement(note, judgement, column);
        note.hit = true;
      });
    }
    return false;
  }

  /**
   * Checks if the player is holding a column with a mine note at the judgement line.
   * Mines damage the player when held at the same position.
   * @param {number} column - Column index
   * @param {number} now - Current time in seconds
   * @param {number} beat - Current beat position
   * @returns {boolean} Whether a mine was triggered
   */
  checkMines(column, now, beat) {
    // Find mine notes that are very close to the current beat (at judgment line)
    const mineNotes = this.notes.filter(n => 
      !n.hit && 
      n.column === column && 
      n.type === "M" && 
      Math.abs(n.beat - beat) <= 0.1 // Small beat window
    );
  
    let hitMine = false;
    
    for (const mineNote of mineNotes) {
      // Double-check using the renderer's position calculation
      const { yPos } = this.renderer.calculateVerticalPosition(mineNote, now, beat);
      const judgmentLine = this.renderer.JUDGE_LINE;
      
      if (Math.abs(yPos - judgmentLine) <= 12) { // 12 pixel tolerance
        this.triggerMine(mineNote);
        hitMine = true;
      }
    }
    
    return hitMine;
  }
  
  /**
   * Applies damage and breaks combo when a mine note is triggered.
   * Respects mine damage multiplier from the skill system.
   * @param {Object} mineNote - The mine note that was hit
   */
  triggerMine(mineNote) {
    this.createExplosion(mineNote, "mine");
    mineNote.hit = true;
    mineNote.sprite?.destroy();
    
    // Apply mine damage reduction from skills
    const mineDamageMultiplier = this.skillSystem ? this.skillSystem.getMineDamageMultiplier() : 1.0;
    const damage = Math.floor(10 * mineDamageMultiplier);
    
    this.health = Math.max(0, this.health - damage);
    this.combo = 0;
    
    // Trigger mine hit skill activation
    if (this.skillSystem) {
      this.skillSystem.checkSkillActivation('on_mine_hit', {});
    }
  }

  /**
   * Checks if a hold or roll note should begin based on current timing.
   * Initializes the hold tracking state for the column.
   * @param {number} column - Column index
   * @param {number} now - Current time in seconds
   * @param {number} beat - Current beat position
   */
  checkHoldStart(column, now, beat) {
    const closestHold = this.findClosestNote(column, beat, ["2", "4"]);
    
    if (closestHold) {
      this.processNoteIfInWindow(closestHold, now, column, (note, timeDelta) => {
        const judgement = this.getJudgement(timeDelta);
        
        if (!note.progress) {
          this.processJudgement(note, judgement, column);
        }
        
        this.activeHolds[column] = {
          note: note,
          startTime: now,
          progress: 0,
          tapped: 0,
          pressCount: 0,
          active: true,
          inactive: false,
          lastPress: now,
          lastRelease: null,
          lastTap: now
        };
        note.holdActive = true;
        
        this.toggleHoldExplosion(column, true);
      });
    }
  }

  /**
   * Handles key release during an active hold note.
   * Applies forgiveness window before marking the hold as inactive.
   * @param {number} column - Column index
   * @param {number} now - Current time in seconds
   */
  checkHoldRelease(column, now) {
    const hold = this.activeHolds[column];
    if (hold) {
      hold.lastRelease = now;

      if (hold.note.type === "2") {
        const holdForgiveness = this.getHoldForgiveness();
        const remaining = hold.note.secLength - (now - hold.startTime);
        if (remaining > holdForgiveness) {
          hold.active = false;
          hold.inactive = true;
          this.toggleHoldExplosion(column, false);
        }
      }
    }
  }
  
  /**
   * Spawns a hit explosion at the note's position through the renderer.
   * @param {Object} note - The note that was hit
   * @param {string} [type="normal"] - Explosion type
   */
  createExplosion(note, type = "normal") {
    this.renderer.createExplosion(note, type);
  }

  /**
   * Shows or hides the hold explosion at a column's judgement line.
   * @param {number} column - Column index
   * @param {boolean} visible - Whether the hold explosion should be visible
   */
  toggleHoldExplosion(column, visible) {
    this.renderer.toggleHoldExplosion(column, visible);
  }
  
  /**
   * Triggers gamepad haptic feedback when enabled in settings.
   * @param {number} [duration=25] - Vibration duration in milliseconds
   */
  vibrate(duration = 25) {
    Account.settings.hapticFeedback && this.this.gamepad.vibrate(duration);
  }
  
  /**
   * Returns judgement windows modified by skill system multipliers.
   * @returns {Object} Judgement window thresholds in milliseconds
   */
  getAdjustedJudgementWindows() {
    const baseWindows = { ...this.scene.JUDGE_WINDOWS };
    const multiplier = this.skillSystem ? this.skillSystem.getJudgementWindowMultiplier() : 1.0;
    
    Object.keys(baseWindows).forEach(judgement => {
      baseWindows[judgement] *= multiplier;
    });
    
    return baseWindows;
  }

  /**
   * Returns hold note forgiveness duration with skill system modifier.
   * @returns {number} Forgiveness window in seconds
   */
  getHoldForgiveness() {
    const baseForgiveness = this.HOLD_FORGIVENESS;
    const multiplier = this.skillSystem ? this.skillSystem.getHoldForgivenessMultiplier() : 1.0;
    return baseForgiveness * multiplier;
  }

  /**
   * Returns roll note tap forgiveness duration with skill system modifier.
   * @returns {number} Forgiveness window in seconds
   */
  getRollForgiveness() {
    const baseForgiveness = this.ROLL_FORGIVENESS;
    const multiplier = this.skillSystem ? this.skillSystem.getRollForgivenessMultiplier() : 1.0;
    return baseForgiveness * multiplier;
  }

  /**
   * Evaluates the timing delta against adjusted judgement windows.
   * Updates the perfect streak counter and records to timing history.
   * @param {number} timeDelta - Time difference in seconds (negative = early, positive = late)
   * @returns {string} Judgement name: "marvelous", "perfect", "great", "good", "boo", or "miss"
   */
  getJudgement(timeDelta) {
    this.timingStory.push(timeDelta);
    
    // Use adjusted judgement windows (now in milliseconds)
    const judgeWindows = this.getAdjustedJudgementWindows();
    
    const absTimeDelta = Math.abs(timeDelta * 1000); // Convert to milliseconds
    
    for (const [judgement, window] of Object.entries(judgeWindows)) {
      if (absTimeDelta <= window) {
        // Update perfect streak
        if (judgement === 'marvelous' || judgement === 'perfect') {
          this.perfectStreak++;
        } else {
          this.perfectStreak = 0;
        }
        return judgement;
      }
    }
    return "miss";
  }
    
  /**
   * Processes a judgement result by updating score, combo, health, and accuracy.
   * Applies skill system modifiers including score multipliers, health gains,
   * combo shields, and judgement conversions.
   * @param {Object} note - The note that was judged
   * @param {string} judgement - The judgement result
   * @param {number} column - Column index
   * @param {string} type - Note type: "normal" or "freeze"
   */
  processJudgement(note, judgement, column, type = "normal") {
    // Check for combo shield before processing miss
    if (judgement === "miss" && this.comboShieldActive) {
      judgement = "boo";
      this.comboShieldActive = false;
    }
    
    // Check for skill activation based on judgement
    if (this.skillSystem) {
      this.skillSystem.checkSkillActivation('on_miss', { judgement });
      
      // Check perfect streak
      if (this.perfectStreak > 0) {
        this.skillSystem.checkSkillActivation('on_perfect_streak', { 
          perfectStreak: this.perfectStreak 
        });
      }
    }
    
    // Apply judgement conversion from skills
    if (this.skillSystem) {
      const conversion = this.skillSystem.getJudgementConversion();
      if (conversion && judgement === conversion.from) {
        judgement = conversion.to;
      }
    }
    
    // Filter OK/N.G. judgements
    let judgementKey = "";
    
    switch (judgement) {
      case "ok":
        judgementKey = "marvelous";
        break;
      case "n.g.":
      case "ng":
        judgementKey = "boo";
        judgement = "n.g.";
        break;
      default:
        judgementKey = judgement;
    }

    // Judge marvelous if autoplay
    if (this.autoplay) {
      judgement = type == "normal" ? "marvelous" : "ok";
      judgementKey = "marvelous";
    }
    
    // Apply score multiplier from skills
    const scoreMultiplier = this.skillSystem ? this.skillSystem.getScoreMultiplier(judgementKey) : 1.0;
    const scoreValue = Math.floor(this.scene.SCORE_VALUES[judgementKey] * scoreMultiplier);
    
    if (!this.gameOver) this.score += scoreValue;
    
    // Update judgement counts
    this.judgementCounts[judgementKey]++;

    if (judgement === "miss") {
      this.combo = 0;
      this.health = Math.max(0, this.health - 5);
    } else {
      this.combo++;
      
      // Apply health gain multiplier from skills
      const healthGainMultiplier = this.skillSystem ? this.skillSystem.getHealthGainMultiplier() : 1.0;
      const healthGain = Math.floor(2 * healthGainMultiplier);
      
      if (!this.gameOver) this.health = Math.min(this.getMaxHealth(), this.health + healthGain);
      if (this.combo > this.maxCombo) {
        this.maxCombo = this.combo;
      }
    }

    // Update accuracy
    this.updateAccuracy();

    // Update UI
    this.updateUI();

    // Show judgement text
    this.showJudgementText(judgement, column, type);
  }
  
  /**
   * Returns maximum health including skill system bonuses.
   * @returns {number} Maximum health value
   */
  getMaxHealth() {
    const baseHealth = this.maxHealth;
    const bonus = this.skillSystem ? this.skillSystem.getMaxHealthBonus() : 0;
    return baseHealth + bonus;
  }
  
  /**
   * Returns note speed multiplier combined with skill system modifiers.
   * @returns {number} Combined speed multiplier
   */
  getNoteSpeedMultiplier() {
    const baseMultiplier = this.renderer.NOTE_SPEED_MULTIPLIER;
    const skillMultiplier = this.skillSystem ? this.skillSystem.getNoteSpeedMultiplier() : 1.0;
    return baseMultiplier * skillMultiplier;
  }
  
  /**
   * Recalculates accuracy as a weighted percentage of achieved vs possible score.
   * Updates the accuracy bar in the HUD.
   */
  updateAccuracy() {
    if (this.gameOver) return;
    
    const weights = {
      marvelous: 1.0,
      perfect: 0.9,
      great: 0.8,
      good: 0.5,
      boo: 0.25,
      miss: 0.0
    };

    let totalWeight = 0;
    let achievedWeight = 0;

    // Calculate weights for all judged notes
    for (const [judgement, count] of Object.entries(this.judgementCounts)) {
      const weight = weights[judgement];
      totalWeight += count * 1.0; // Maximum possible weight for each note
      achievedWeight += count * weight;
    }

    // Add remaining notes as misses (0 weight)
    const judgedNotes = Object.values(this.judgementCounts).reduce((a, b) => a + b, 0);
    const remainingNotes = Math.max(0, this.totalNotes - judgedNotes);
    totalWeight += remainingNotes * 1.0; // Maximum possible weight for remaining notes
    // achievedWeight stays the same for remaining notes (they count as 0)

    // Calculate final accuracy (0-100%)
    this.accuracy = totalWeight > 0 ? (achievedWeight / totalWeight) * 100 : 100;
    
    // Clamp to 0-100%
    this.accuracy = Phaser.Math.clamp(this.accuracy, 0, 100);
    
    // Update accuracy bar in HUD if it exists
    if (this.accuracyBar) {
      const accuracyWidth = Math.floor(Math.max(1, (this.accuracy / 100) * this.ACCURACY_BAR_WIDTH));
      this.accuracyBar.crop(new Phaser.Rectangle(0, 0, accuracyWidth, 2));
    }
  }

  /**
   * Updates the HUD display with current combo, score, and pulsing effects.
   */
  updateUI() {
    this.comboText.write(this.combo.toString());
    this.comboText.tint = this.getComboColor(this.combo);

    this.scoreText.write(this.score.toString().padStart(8, "0"));
    
    // Pulse combo on increase
    if (this.combo > 0) {
      this.pulseText(this.comboText);
    }
    
    this.hud.alpha = this.gameOver ? 0.5 : 1;
  }
  
  /**
   * Returns a letter grade based on current accuracy.
   * @returns {string} Grade from "SSS+" down to "F"
   */
  getScoreRating() {
    const acc = this.accuracy;
    
    if (acc >= 98) return "SSS+";
    if (acc >= 95) return "SSS";
    if (acc >= 92.5) return "SS";
    if (acc >= 90) return "S";
    if (acc >= 80) return "A";
    if (acc >= 70) return "B";
    if (acc >= 60) return "C";
    if (acc >= 50) return "D";
    if (acc >= 40) return "E";
    return "F";
  }

  /**
   * Displays the judgement text with color, animation, and optional receptor pulse.
   * Freeze judgements show as smaller floating text near the receptor.
   * @param {string} judgement - The judgement to display
   * @param {number} column - Column index for receptor pulsing
   * @param {string} type - "normal" or "freeze" for different display styles
   */
  showJudgementText(judgement, column, type) {
    const colors = {
      marvelous: 0x00ffff,
      perfect: 0xffff00,
      great: 0x00ff00,
      good: 0x0000ff,
      boo: 0xffa500,
      miss: 0xff0000,
      ok: 0x00cc00,
      ng: 0x22ffff
    };
    const frames = {
      marvelous: 0,
      perfect: 1,
      great: 2,
      good: 3,
      boo: 4,
      miss: 5,
      ok: 0,
      ng: 4
    };
    
    let tintColor = colors[judgement.replace("n.g.", "ng")];
     
    if (type == "freeze") {
      const text = new Text(this.renderer.receptors[column].x, this.renderer.JUDGE_LINE + 12 * this.renderer.DIRECTION, judgement, FONTS.tiny_stroke);
      text.tint = tintColor;
      text.anchor.setTo(0.5);
      game.add.tween(text).to({ alpha: 0, y: text.y + (8 * this.renderer.DIRECTION) }, 250, "Linear", true, 25).onComplete.addOnce(() => text.destroy());
    } else {
      this.judgementText.frame = frames[judgement.replace('n.g.', 'ng')];
      this.judgementText.alpha = 1;
      this.judgementText.scale.set(1);
  
      game.tweens.removeFrom(this.judgementText);
      
      // This is the old tween animation, disabled and replaced by this new one
      //game.add.tween(this.judgementText.scale).to({ x: 1.5, y: 1 }, 200, "Linear", true).yoyo(true);
      //game.add.tween(this.judgementText).to({ alpha: 0 }, 200, "Linear", true, 200);
      
      const duration = 200;
      
      game.add
        .tween(this.judgementText.scale)
        .to({ x: 0.4, y: 1.4 }, duration / 4, "Linear", true, 0)
        .yoyo(true);
      game.add.tween(this.judgementText.scale).to({ x: 1.3 }, duration, "Linear", true, duration);
      game.add.tween(this.judgementText).to({ alpha: 0 }, duration, "Linear", true, duration);
      
      if (column !== undefined && judgement !== "miss") {
        const receptor = this.receptors[column];
        this.pulseSprite(receptor);
      }
    }
  }

  /**
   * Briefly pulses a text display's scale for combo feedback.
   * @param {Object} text - Text display to pulse
   */
  pulseText(text) {
    text.scale.set(1);
    game.add.tween(text.scale).to({ x: 1.3, y: 1.3 }, 100, "Linear", true).yoyo(true);
  }

  /**
   * Briefly pulses a sprite's scale on judgement.
   * @param {Object} sprite - Sprite to pulse
   */
  pulseSprite(sprite) {
    sprite.scale.set(1);
    game.add.tween(sprite.scale).to({ x: 1.2, y: 1.2 }, 50, "Linear", true).yoyo(true);
  }
  
  /**
   * Returns a color that transitions from white to yellow as combo increases.
   * @param {number} combo - Current combo count
   * @returns {number} RGB color value
   */
  getComboColor(combo) {
    const max = 100;
    const value = Math.min(max, combo);
    const r = Math.floor(255 + (255 - 255) * (value / max));
    const g = Math.floor(255 + (255 - 255) * (value / max));
    const b = Math.floor(255 + (0 - 255) * (value / max));
    return (r << 16) | (g << 8) | b;
  }
  
  /**
   * Callback for skill system health regeneration.
   * @param {number} amount - Health to restore
   */
  onSkillHpRegen(amount = 0) {
    if (!this.gameOver) {
      this.health = Math.min(this.getMaxHealth(), this.health + amount);
    }
  }
  
  /**
   * Activates the combo shield, converting the next miss into a non-combo-breaking boo.
   */
  onComboShield() {
    this.comboShieldActive = true;
  }
  
  /**
   * Returns the BPM active at the given beat from the renderer.
   * @param {number} [beat=0] - Beat position
   * @returns {number} Active BPM value
   */
  getCurrentBPM(beat = 0) {
    return this.renderer.getCurrentBPM(beat);
  }
  
  /**
   * Returns the last BPM value for the given time from the renderer.
   * @param {number} time - Time value
   * @param {string} valueType - Requested value type
   * @returns {number} BPM value
   */
  getLastBpm(time, valueType) {
    return this.renderer.getLastBpm(time, valueType);
  }
  
  /**
   * Converts a beat position to seconds using the renderer timing map.
   * @param {number} beat - Beat position
   * @returns {number} Time in seconds
   */
  beatToSec(beat) {
    return this.renderer.beatToSec(beat);
  }
  
  /**
   * Converts a time in seconds to a beat position using the renderer timing map.
   * @param {number} sec - Time in seconds
   * @returns {number} Beat position
   */
  secToBeat(sec) {
    return this.renderer.secToBeat(sec);
  }
  
  /**
   * Renders the chart by delegating to ChartRenderer with current active holds.
   * Called each frame to update note positions and visual elements.
   * @returns {Object} Current timing state {now, beat}
   */
  render() {
    if (!this.scene.startTime || this.scene.isPaused) return;

    this.renderer.scene.activeHolds = this.activeHolds;

    const { now, beat } = this.scene.getCurrentTime();
    this.renderer.render(now, beat);
    
    return { now, beat };
  }
  
  /**
   * Main gameplay loop called each frame.
   * Processes input, updates holds, checks skill activations, and manages health.
   * Handles both manual input and auto-play modes.
   * @returns {Object} Current timing state {now, beat}
   */
  update() {
    const { now, beat } = this.scene.getCurrentTime();

    // Input handling
    if (!this.autoplay) {
      Object.keys(this.keymap).forEach(key => {
        if (this.gamepad.pressed[key]) this.handleInput(this.keymap[key], true);
        else if (this.gamepad.released[key]) this.handleInput(this.keymap[key], false);
      });
      
      // Check mines for currently pressed columns
      for (let column = 0; column < 4; column++) {
        if (this.inputStates[column]) {
          this.checkMines(column, now, beat);
        }
      }
    } else {
      this.autoPlay();
    }
    
    // Key down/up animation
    for (let i = 0; i < 4; i++) {
      const receptor = this.receptors[i];
      const down = this.inputStates[i];
      if (receptor.down != down) {
        receptor.down = down;
      }
      receptor.frame = down ? 0 : 2;
    }
    
    // Check for skill activations
    if (this.skillSystem) {
      this.skillSystem.update();
      
      if (this.combo > 0) {
        this.skillSystem.checkSkillActivation('on_combo', { combo: this.combo });
        this.skillSystem.checkSkillActivation('on_high_combo', { combo: this.combo });
      }
      
      if (this.health <= 30) {
        this.skillSystem.checkSkillActivation('on_low_health', { health: this.health });
      }
      
      // Check critical health
      if (this.health <= 15) {
        this.skillSystem.checkSkillActivation('on_critical_health', { health: this.health });
      }
    }

    // Update health
    if (this.health != this.previousHealth) {
      this.previousHealth = this.health;
      
      const tween = game.add.tween(this.lifebarMiddle);
      tween.to({ width: (this.health / this.getMaxHealth()) * this.HEALTH_WIDTH }, 100, Phaser.Easing.Quadratic.In, true);
      tween.onUpdateCallback(() => {
        this.lifebarEnd.x = this.lifebarMiddle.width;
      });
      
      if (this.health <= 0) {
        this.gameOver = true;
        this.health = 0;
      };
      
      this.healthText.write(this.health.toString());
    }
    
    this.lifebarEnd.x = this.lifebarMiddle.width;
        
    if (this.accuracyBar) {
      if (this.accuracy <= 0) {
        this.accuracyBar.visible = false;
      } else {
        this.accuracyBar.visible = true;
      }
    }
    
    // Update rendered note speed
    this.renderer.noteSpeedMultiplier = this.getNoteSpeedMultiplier();

    // Update active holds
    Object.entries(this.activeHolds).forEach(([col, hold]) => {
      const { now } = this.scene.getCurrentTime();
      
      if (this.autoplay || hold.note.type === "2") {
        if (!hold.active) {
          const holdForgiveness = this.getHoldForgiveness();
          const sinceRelease = now - hold.lastRelease;
          if (sinceRelease > holdForgiveness) {
            hold.active = false;
            hold.inactive = true;
            hold.note.miss = true;
            this.toggleHoldExplosion(col, false);
          }
        }
      } else if (hold.note.type === "4") {
        const rollForgiveness = this.getRollForgiveness();
        const sinceLastTap = now - hold.lastTap;
        if (sinceLastTap > rollForgiveness) {
          hold.inactive = true;
          hold.active = false;
          hold.note.miss = true;
          this.toggleHoldExplosion(col, false);
        }
      }

      hold.progress = now - hold.startTime;
      if (hold.progress >= hold.note.secLength) {
        let judgement = "n.g.";

        if (hold.note.type === "2") {
          judgement = !hold.note.miss ? "ok" : "n.g.";
        } else if (hold.note.type === "4") {
          const requiredTaps = Math.ceil(hold.note.beatLength * this.ROLL_REQUIRED_INTERVALS);
          if (hold.note.beatLength <= 0.5) {
            judgement = "ok";
          } else {
            judgement = hold.tapped >= requiredTaps && !hold.note.miss ? "ok" : "n.g.";
          }
        }
      
        hold.note.finish = true;
        
        this.vibrate(REGULAR_VIBRATION_INTENSITY)

        this.processJudgement(hold.note, judgement, Number(col), "freeze");
        hold.note.hit = true;
        this.toggleHoldExplosion(col, false);
        delete this.activeHolds[col];
      }
    });
    
    return { now, beat };
  }

  /**
   * Cleans up all renderer resources and sprite groups.
   */
  destroy() {
    if (this.renderer) {
      this.renderer.destroy();
    }
  }
}
