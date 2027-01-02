/**
 * @class OnScreenKeyboard
 * @category Core Game Classes
 * @summary Touchscreen on-screen keyboard overlay
 * @constructor
 * @param {number} [x=60] - Initial horizontal position of the keyboard sprite
 * @param {number} [y=75] - Initial vertical position of the keyboard sprite
 * @features
 * Renders a texture-based keyboard with individually mapped keys
 * Navigates keys with the dpad or arrow keys and a blinking cursor
 * Types with A, erases with B, confirms with START, toggles caps with SELECT
 * Highlights the currently active key and shift state
 * Supports symbol and shift toggle keys plus action keys
 * Sends typed input to the window's focused element
 * @description
 * OnScreenKeyboard is a full character keyboard rendered as a Phaser sprite whose
 * keys are defined as rectangles over the 'ui_keyboard' texture. A blinking cursor
 * selects a key, moved with the dpad or arrow keys. The A button presses the selected
 * key, B erases, START confirms, and SELECT toggles caps lock. Typed input is routed
 * through onDown/onUp signals to any focused element that exposes a receiveInput
 * function. A first highlight pass draws the blinking cursor and a second pass draws
 * the white box on the key currently held down.
 * @example
 * // Modding usage example
 * const keyboard = new OnScreenKeyboard(60, 75);
 * keyboard.onDown.add((key, input) => {
 *   console.log(`Key ${key.code} produced "${input}"`);
 * });
 * // Simulate pressing the first key
 * keyboard.onKeyDown(keyboard.keys[0]);
 */
class OnScreenKeyboard extends Phaser.Sprite {
  constructor(x, y) {
    super(game, x || 60, y || 75, "ui_keyboard", 0);
    
    /** @type {Object[]} Definitions of every key drawn on the keyboard texture */
    this.keys = [
      { top: 4, left: 4, width: 7, height: 7, code: "1", symbol: "1" }, 
      { top: 4, left: 14, width: 7, height: 7, code: "2", symbol: "2" },
      { top: 4, left: 24, width: 7, height: 7, code: "3", symbol: "3" },
      { top: 4, left: 34, width: 7, height: 7, code: "4", symbol: "4" },
      { top: 4, left: 44, width: 7, height: 7, code: "5", symbol: "5" },
      { top: 4, left: 54, width: 7, height: 7, code: "6", symbol: "6" },
      { top: 4, left: 64, width: 7, height: 7, code: "7", symbol: "7" },
      { top: 4, left: 74, width: 7, height: 7, code: "8", symbol: "8" },
      { top: 4, left: 84, width: 7, height: 7, code: "9", symbol: "9" },
      { top: 4, left: 94, width: 7, height: 7, code: "0", symbol: "0" },
      { top: 4, left: 104, width: 11, height: 7, code: "Backspace", action: "erase", shortcut: "b" },
      { top: 14, left: 4, width: 7, height: 7, code: "q", symbol: "%" },
      { top: 14, left: 14, width: 7, height: 7, code: "w", symbol: "\\" },
      { top: 14, left: 24, width: 7, height: 7, code: "e", symbol: "|" },
      { top: 14, left: 34, width: 7, height: 7, code: "r", symbol: "=" },
      { top: 14, left: 44, width: 7, height: 7, code: "t", symbol: "[" },
      { top: 14, left: 54, width: 7, height: 7, code: "y", symbol: "]" },
      { top: 14, left: 64, width: 7, height: 7, code: "u", symbol: "<" },
      { top: 14, left: 74, width: 7, height: 7, code: "i", symbol: ">" },
      { top: 14, left: 84, width: 7, height: 7, code: "o", symbol: "{" },
      { top: 14, left: 94, width: 7, height: 7, code: "p", symbol: "}" },
      { top: 14, left: 104, width: 11, height: 7, action: "symbol" },
      { top: 24, left: 4, width: 7, height: 7, code: "a", symbol: "@" },
      { top: 24, left: 14, width: 7, height: 7, code: "s", symbol: "#" },
      { top: 24, left: 24, width: 7, height: 7, code: "d", symbol: "$" },
      { top: 24, left: 34, width: 7, height: 7, code: "f", symbol: "^" },
      { top: 24, left: 44, width: 7, height: 7, code: "g", symbol: "&" },
      { top: 24, left: 54, width: 7, height: 7, code: "h", symbol: "-" },
      { top: 24, left: 64, width: 7, height: 7, code: "j", symbol: "+" },
      { top: 24, left: 74, width: 7, height: 7, code: "k", symbol: "(" },
      { top: 24, left: 84, width: 7, height: 7, code: "l", symbol: ")" },
      { top: 24, left: 94, width: 7, height: 7, char: ";", symbol: "/" },
      { top: 24, left: 104, width: 11, height: 7, code: "Enter", action: 'enter', char: "\n", symbol: "\n", shortcut: "a" },
      { top: 34, left: 4, width: 9, height: 7, code: "Shift", action: "shift" },
      { top: 34, left: 16, width: 7, height: 7, code: "z", symbol: "*" },
      { top: 34, left: 26, width: 7, height: 7, code: "x", symbol: "\"" },
      { top: 34, left: 36, width: 7, height: 7, code: "c", symbol: "'" },
      { top: 34, left: 46, width: 7, height: 7, code: "v", symbol: ":" },
      { top: 34, left: 56, width: 7, height: 7, code: "b", symbol: ";" },
      { top: 34, left: 66, width: 7, height: 7, code: "n", symbol: "!" },
      { top: 34, left: 76, width: 7, height: 7, code: "m", symbol: "?" },
      { top: 34, left: 86, width: 7, height: 7, char: "_", symbol: "∥" },
      { top: 34, left: 96, width: 7, height: 7, char: ".", symbol: "▶" },
      { top: 34, left: 106, width: 9, height: 7, code: "Shift", action: "shift", shortcut: "select" },
      { top: 44, left: 4, width: 7, height: 7, gamepad: true, code: 0 },
      { top: 44, left: 14, width: 7, height: 7, gamepad: true, code: 1, symbol: "•" },
      { top: 44, left: 24, width: 7, height: 7, gamepad: true, code: 2, symbol: "❤" },
      { top: 44, left: 34, width: 7, height: 7, gamepad: true, code: 3, symbol: "★" },
      { top: 44, left: 44, width: 31, height: 7, code: " ", char: " ", symbol: " " },
      { top: 44, left: 98, width: 7, height: 7, code: "ArrowLeft", action: "left", shortcut: "left" },
      { top: 44, left: 88, width: 7, height: 7, code: "ArrowDown", action: "down", shortcut: "down" },
      { top: 44, left: 78, width: 7, height: 7, code: "ArrowUp", action: "up", shortcut: "up" },
      { top: 44, left: 108, width: 7, height: 7, code: "ArrowRight", action: "right", shortcut: "right" }
    ];
    
    /** @type {Object} Map of special key action names to methods of this class */
    this.actionMap = {
      'symbol': this.toggleSymbol,
      'shift': this.toggleShift
    };
    
    /** @type {Phaser.Graphics} First pass: blinking cursor drawn on the selected key */
    this.cursor = game.add.graphics(0, 0);
    this.addChild(this.cursor);
    
    /** @type {Phaser.Graphics} Second pass: white box drawn on the key being held down */
    this.highlight = game.add.graphics(0, 0);
    this.addChild(this.highlight);
    
    /** @type {boolean} Whether the keyboard sprite is visible */
    this.visible = true;
    
    /** @type {?Object} The key currently being pressed or hovered */
    this.activeKey = null;
    /** @type {?Object} The key pressed via the physical keyboard */
    this.keyboardKey = null;
    /** @type {?Object} The key currently selected by the navigation cursor */
    this.cursorKey = this.keys.find(key => !key.gamepad && key.width > 0 && key.height > 0) || null;
    /** @type {?Object} The key held down with the gamepad A or B button */
    this.heldGamepadKey = null;
    /** @type {?Object} Direct gamepad/touch state from the previous frame */
    this.directPrev = null;
    /** @type {boolean} Shift state from the previous frame */
    this.previousShiftState = false;
    /** @type {?Object} Active key from the previous frame */
    this.previousActiveKey = null;
    
    /** @type {?string} Key code of the last pressed key */
    this.keycode = null;
    
    /** @type {boolean} Whether the symbol key layer is active */
    this.symbol = false;
    /** @type {boolean} Whether virtual caps lock is active */
    this.capsLock = false;
    /** @type {boolean} Whether a physical Shift key is currently held */
    this.shiftHeld = false;
    /** @type {boolean} Effective shift state after applying held Shift to caps lock */
    this.shift = false;
    /** @type {Set<string>} Physical Shift keys currently held */
    this.physicalShiftKeys = new Set();
    
    /** @type {Phaser.Signal} Dispatched with the key and input value when a key is pressed */
    this.onDown = new Phaser.Signal();
    /** @type {Phaser.Signal} Dispatched with the key when a key is released */
    this.onUp = new Phaser.Signal();
    
    this.addListeners();
    
    game.add.existing(this);
  }
  
  /**
   * Registers keyboard listeners that map physical key presses to keyboard keys.
   * Arrow keys move the navigation cursor instead of typing.
   */
  addListeners() {
    inputManager.keyboardListener.onDown.add((_, event) => {
      if (event.key === 'Shift') {
        this.setPhysicalShift(event.code || event.key, true);
        return;
      }

      const direction = {
        ArrowUp: 'up',
        ArrowDown: 'down',
        ArrowLeft: 'left',
        ArrowRight: 'right'
      }[event.key];

      if (direction) {
        this.moveCursor(direction);
        return;
      }

      // Press the corresponding key
      const keyName = /^[A-Z]$/.test(event.key) ? event.key.toLowerCase() : event.key;
      const key = this.keys.find(k => !k.gamepad && (k.code == event.key || k.code == keyName || k.char == event.key));

      if (key) {
        this.keyboardKey = key;
      }
    });

    inputManager.keyboardListener.onUp.add((_, event) => {
      if (event && event.key === 'Shift') {
        this.setPhysicalShift(event.code || event.key, false);
        return;
      }

      this.keyboardKey = null;
    });
  }

  /**
   * Updates held physical Shift keys and recomputes the effective shift state.
   * @param {string} code - Physical key code, such as ShiftLeft or ShiftRight
   * @param {boolean} pressed - Whether the key is held
   */
  setPhysicalShift(code, pressed) {
    if (pressed) {
      this.physicalShiftKeys.add(code);
    } else {
      this.physicalShiftKeys.delete(code);
    }

    this.shiftHeld = this.physicalShiftKeys.size > 0;
    this.updateShiftState();
  }

  /**
   * Computes effective shift from caps lock inverted by held Shift.
   */
  updateShiftState() {
    this.shift = this.capsLock !== this.shiftHeld;
  }
  
  /**
   * Reads the physical gamepad and touch directions without keyboard-mapped actions.
   * Keyboard letters are excluded so typing does not also move the cursor.
   * @returns {Object<string, boolean>} Direct held state for the menu actions
   */
  getDirectHeld() {
    const actions = ['up', 'down', 'left', 'right', 'a', 'b', 'select', 'start'];
    let pads = [];
    
    if (typeof gamepad != 'undefined' && gamepad) {
      pads = gamepad.gamepads || [gamepad];
    }
    
    const state = {};
    
    actions.forEach(action => {
      state[action] = pads.some(pad =>
        (pad.gamepadState && pad.gamepadState[action]) ||
        (typeof pad.isTouchControlled == 'function' && pad.isTouchControlled(action) && pad.held[action])
      );
    });
    
    return state;
  }
  
  /**
   * Keeps the cursor on a key that exists in the current layout.
   */
  ensureCursorKey() {
    const keys = this.keys.filter(key => !key.gamepad && key.width > 0 && key.height > 0);
    
    if (!keys.includes(this.cursorKey)) {
      this.cursorKey = keys[0] || null;
    }
  }
  
  /**
   * Applies edge-triggered dpad, face button, and touch controller actions.
   */
  handleDirectInput() {
    const held = this.getDirectHeld();
    const prev = this.directPrev;
    
    if (!prev) {
      this.directPrev = held;
      return;
    }
    
    const busy = held.a || held.b;
    
    if (!busy && !prev.a && !prev.b) {
      if (held.up && !prev.up) this.moveCursor('up');
      if (held.down && !prev.down) this.moveCursor('down');
      if (held.left && !prev.left) this.moveCursor('left');
      if (held.right && !prev.right) this.moveCursor('right');
      if (held.select && !prev.select) this.toggleShift();
      if (held.start && !prev.start) this.confirmInput();
    }
    
    if (held.b) {
      if (!prev.b) this.heldGamepadKey = this.getEraseKey();
    } else if (held.a) {
      if (!prev.a) this.heldGamepadKey = this.cursorKey;
    } else {
      this.heldGamepadKey = null;
    }
    
    this.directPrev = held;
  }
  
  /**
   * Confirms the focused element, matching the START button behavior.
   */
  confirmInput() {
    if (window.focusedElement && typeof window.focusedElement.confirm == 'function') {
      window.focusedElement.confirm();
    }
  }
  
  /**
   * Finds the erase key used by the B button.
   * @returns {?Object} The erase key definition, or null
   */
  getEraseKey() {
    return this.keys.find(key => key.action == 'erase') || null;
  }
  
  /**
   * Moves the navigation cursor to the nearest key in a direction.
   * @param {string} direction - One of 'up', 'down', 'left', or 'right'
   */
  moveCursor(direction) {
    const keys = this.keys.filter(key => !key.gamepad && key.width > 0 && key.height > 0);
    
    if (!keys.length) return;
    
    if (!this.cursorKey || !keys.includes(this.cursorKey)) {
      this.cursorKey = keys[0];
      return;
    }
    
    const current = this.cursorKey;
    const cx = current.left + current.width / 2;
    const cy = current.top + current.height / 2;
    let best = null;
    let bestScore = Infinity;
    
    keys.forEach(key => {
      if (key === current) return;
      
      const kx = key.left + key.width / 2;
      const ky = key.top + key.height / 2;
      let primary;
      let secondary;
      
      switch (direction) {
        case 'left':
          primary = cx - kx;
          secondary = Math.abs(ky - cy);
          break;
        case 'right':
          primary = kx - cx;
          secondary = Math.abs(ky - cy);
          break;
        case 'up':
          primary = cy - ky;
          secondary = Math.abs(kx - cx);
          break;
        case 'down':
          primary = ky - cy;
          secondary = Math.abs(kx - cx);
          break;
        default:
          return;
      }
      
      if (primary <= 0) return;
      
      const score = primary + secondary * 2;
      
      if (score < bestScore) {
        bestScore = score;
        best = key;
      }
    });
    
    if (best) this.cursorKey = best;
  }
  
  /**
   * Returns whether a key can be pressed in the active symbol layer.
   * @param {?Object} key - The key definition to test
   * @returns {boolean} True when the key is valid for the current layer
   */
  isKeyActive(key) {
    if (!key) return false;
    
    const symbolActions = ['symbol', 'erase', 'enter', 'left', 'right', 'up', 'down', 'shift'];
    
    return !(this.symbol && !symbolActions.includes(key.action) && !key.symbol);
  }
  
  /**
   * Second pass: draws the white box on the held key and the active shift keys.
   */
  drawHighlight() {
    this.highlight.clear();
    
    if (this.isKeyActive(this.activeKey)) {
      this.highlight.beginFill(this.tint, 1);
      this.highlight.drawRect(this.activeKey.left, this.activeKey.top, this.activeKey.width, this.activeKey.height);
      this.highlight.endFill();
    }
    
    if (this.shift) {
      this.keys.filter(key => key.action == 'shift').forEach(key => {
        this.highlight.beginFill(this.tint, 0.8);
        this.highlight.drawRect(key.left, key.top, key.width, key.height);
        this.highlight.endFill();
      });
    }
  }
  
  /**
   * First pass: draws the blinking cursor on the selected key.
   */
  drawCursor() {
    this.cursor.clear();
    
    if (!this.cursorKey) return;
    
    const alpha = 0.7 + 0.2 * Math.sin(game.time.now * 0.006);
    
    this.cursor.lineStyle(1, 0xffffff, alpha);
    this.cursor.drawRect(
      this.cursorKey.left + 0.5,
      this.cursorKey.top + 0.5,
      this.cursorKey.width - 1,
      this.cursorKey.height - 1
    );
  }
  
  /**
   * Finds the key whose rectangle contains the given pointer position.
   * @param {Phaser.Pointer} pointer - The pointer to test
   * @returns {?Object} The key at the pointer position, or null
   */
  getKeyUnderPointer(pointer) {
    let { x, y } = pointer;
    
    x -= this.x;
    y -= this.y;
    
    for (const key of this.keys) {
      if (x >= key.left && y >= key.top && x <= key.left + key.width && y <= key.top + key.height) {
        return key;
      }
    }
    
    return null;
  }
  
  /**
   * Toggles the symbol layer and switches the keyboard texture frame.
   */
  toggleSymbol() {
    this.symbol = !this.symbol;
    
    this.frame = this.symbol ? 1 : 0;
  }
  
  /**
   * Toggles virtual caps lock, which uppercases typed input unless Shift is held.
   */
  toggleShift() {
    this.capsLock = !this.capsLock;
    this.updateShiftState();
  }
  
  /**
   * Handles a key press, computing the shifted input and dispatching signals.
   * Action keys toggle shift or symbol or emit a raw enter/erase input instead.
   * @param {Object} key - The key definition that was pressed
   */
  onKeyDown(key) {
    if (key.gamepad) {
      if (this.symbol && !key.symbol) {
        return;
      }
    }
    
    this.keycode = key.code || null;
    
    const rawInput = this.symbol ? key.symbol || key.char || key.code || '' : key.char || key.code || key.symbol || '';
    
    if (typeof rawInput != 'string') return;
    
    const input = this.shift ? rawInput.toUpperCase() : rawInput.toLowerCase();
    
    this.onDown.dispatch(key, input);
    
    if (key) {
      if (!this.handleAction(key.action)) {
        this.sendInput(key, input);
      }
    } else {
      this.sendInput(key, input);
    }
  }
  
  /**
   * Handle special key actions like 'symbol' or 'shift'
   * @param {string} action - The name of the action to execute
   */
  handleAction(action) {
    const callback = this.actionMap[action];
    
    if (typeof callback == 'function') {
      callback.call(this, action);
      return true;
    }
    
    return false;
  }
  
  /**
   * Sends the typed input to the window's focused element if it supports receiving input.
   * @param {Object} [key={}] - The key definition that was pressed
   * @param {string} [input=''] - The resolved character string to send
   */
  sendInput(key = {}, input = '') {
    if (window.focusedElement && typeof window.focusedElement.receiveInput == 'function') {
      window.focusedElement.receiveInput(key, input);
    }
  }
  
  /**
   * Clears the active keycode and dispatches the key-up signal.
   * @param {Object} key - The key definition that was released
   */
  onKeyUp(key) {
    this.keycode = null;
    this.onUp.dispatch(key);
  }
  
  /**
   * Polls input, executes pressed keys, and redraws the cursor and highlight.
   * Call every frame while the keyboard is on screen.
   */
  update() {
    this.ensureCursorKey();
    this.handleDirectInput();
    
    if (this.game === null || this.destroyPhase) return;
    
    const pointer = game.input.activePointer;
    
    if (pointer.isDown) {
      this.activeKey = this.getKeyUnderPointer(pointer);
      this.heldGamepadKey = null;
    } else if (this.keyboardKey) {
      this.activeKey = this.keyboardKey;
      this.heldGamepadKey = null;
    } else {
      this.activeKey = this.heldGamepadKey;
    }
    
    if (this.activeKey != this.previousActiveKey) {
      if (this.isKeyActive(this.activeKey)) {
        this.onKeyDown(this.activeKey);
      } else {
        this.onKeyUp(this.previousActiveKey);
      }
    }
    
    if (this.game === null || this.destroyPhase) return;
    
    this.drawCursor();
    this.drawHighlight();
    
    this.previousShiftState = this.shift;
    this.previousActiveKey = this.activeKey;
  }
}
