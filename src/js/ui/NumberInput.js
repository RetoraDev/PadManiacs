/**
 * @class NumberInput
 * @category UI Classes
 * @summary Numeric value input dialog
 * @constructor
 * @param {object} [config={}] - Config with min, max, decimals, and initial text
 * @features
 * Clamped numeric range with min and max enforcement
 * Decimal place support with fixed formatting
 * Cursor can be moved left/right across digits (skipping sign and separator)
 * Up/down adjusts the digit under cursor by its place value, respecting step
 * Dispatches the numeric value on confirm or cancel
 * @description
 * NumberInput extends TextInput to edit numeric values instead of free text.
 * The input is clamped to a min/max range, honors a decimal-place count, and
 * restricts the permitted characters accordingly. Cursor movement is limited to
 * digits, and up/down changes the selected digit's place value while respecting
 * the configured step granularity.
 * @example
 * // Modding usage example
 * const input = new NumberInput({
 *   text: '7',
 *   min: 0, max: 10, decimals: 0,
 *   onConfirm: (value) => setSpeed(value)
 * });
 */
class NumberInput extends TextInput {
  constructor(config = {}) {
    config = {
      text: "0",
      min: 0,
      max: Infinity,
      decimals: 0,
      step: null,
      x: 120,
      y: 35,
      width: 10,
      height: 2,
      onConfirm: null,
      onCancel: null,
      ...config
    };

    const initialValue = typeof config.text === 'number' ? config.text : parseFloat(config.text) || 0;
    const baseStep = (typeof config.step === 'number' && config.step > 0) ? config.step : Math.pow(10, -config.decimals);
    const clampedValue = Math.min(config.max, Math.max(config.min, initialValue));
    let displayText = config.decimals > 0 ? clampedValue.toFixed(config.decimals).replace(/0+$/, '').replace(/\.$/, '') : Math.round(clampedValue).toString();
    if (displayText === '-0' || displayText === '') displayText = '0';

    super({
      text: displayText,
      x: config.x,
      y: config.y,
      width: config.width,
      height: config.height,
      useNewLine: false,
      maxLength: 12,
      charset: config.decimals > 0 ? "1234567890.-" : "1234567890-",
      limitedCharacters: config.decimals > 0 ? { ".": 1, "-": 1 } : { "-": 1 },
      onConfirm: config.onConfirm,
      onCancel: config.onCancel
    });
    
    this.cursor.clear();
    this.cursor.beginFill(this.window.fontTint, 1);
    this.cursor.drawRect(0, 6, 4, 1);
    this.cursor.endFill();

    /** @type {number} Minimum allowed value */
    this.min = config.min;
    /** @type {number} Maximum allowed value */
    this.max = config.max;
    /** @type {number} Number of decimal places to display */
    this.decimals = config.decimals;
    /** @type {number} Minimum granularity for value changes */
    this.step = baseStep;
    /** @type {number} Number of decimal places implied by the step */
    this.stepPrecision = this._countDecimals(baseStep, config.decimals);

    /** @type {number} Current cursor position within the text */
    this.currentIndex = this.text.length;
    this.updateCursor();
  }

  /**
   * Computes how many decimal places the step implies.
   * @param {number} step - Step value
   * @param {number} decimals - Configured decimal count
   * @returns {number} Maximum implied decimal count
   */
  _countDecimals(step, decimals) {
    let d = decimals || 0;
    const s = String(step);
    if (s.indexOf('e-') !== -1) {
      const parts = s.split('e-');
      d = Math.max(d, parseInt(parts[1], 10) || 0);
    } else if (s.indexOf('.') !== -1) {
      d = Math.max(d, s.split('.')[1].length);
    }
    return d;
  }

  /**
   * Formats a number using the configured decimal count.
   * @param {number} value - Numeric value to format
   * @returns {string} Formatted text
   */
  formatValue(value) {
    if (this.decimals > 0) {
      let text = value.toFixed(this.decimals).replace(/0+$/, '').replace(/\.$/, '');
      if (text === '-0' || text === '') text = '0';
      return text;
    }
    return Math.round(value).toString();
  }

  /**
   * Formats a number with a fixed decimal count.
   * @param {number} value - Numeric value to format
   * @param {number} decimals - Decimal count to use
   * @returns {string} Formatted text
   */
  formatWithDecimals(value, decimals) {
    const d = Math.max(0, Math.min(12, decimals));
    let text = value.toFixed(d);
    if (/^-0(\.0+)?$/.test(text)) text = text.slice(1);
    return text;
  }

  /**
   * Snaps a numeric value to the nearest multiple of the configured step.
   * @param {number} value - Value to snap
   * @returns {number} Snapped value
   */
  snapToStep(value) {
    if (!isFinite(value)) return this.min;
    const step = this.step || 1;
    let snapped = Math.round(value / step) * step;
    const prec = Math.max(this.decimals || 0, this.stepPrecision || 0, 0);
    snapped = parseFloat(snapped.toFixed(prec + 4));
    if (Object.is(snapped, -0)) snapped = 0;
    return snapped;
  }

  /**
   * Parses the current text into a number clamped to the configured range.
   * @returns {number} The clamped numeric value
   */
  getNumericValue() {
    let value = parseFloat(this.text);
    if (isNaN(value)) value = this.min;
    value = this.snapToStep(value);
    return Math.min(this.max, Math.max(this.min, value));
  }

  /**
   * Returns the index of the first digit in the current text.
   * @returns {number} First digit index, or 0 if none
   */
  getFirstDigitIndex() {
    for (let i = 0; i < this.text.length; i++) {
      if (/[0-9]/.test(this.text[i])) return i;
    }
    return 0;
  }

  /**
   * Returns the index of the last digit in the current text.
   * @returns {number} Last digit index, or 0 if none
   */
  getLastDigitIndex() {
    for (let i = this.text.length - 1; i >= 0; i--) {
      if (/[0-9]/.test(this.text[i])) return i;
    }
    return 0;
  }

  /**
   * Clamps the cursor index to the current text length.
   * @returns {void}
   */
  clampCursor() {
    this.currentIndex = Math.max(0, Math.min(this.currentIndex, this.text.length));
  }

  /**
   * Returns the decimal exponent of the digit at the given index.
   * @param {number} index - Index of the digit to inspect
   * @param {string} [text] - Text to inspect, defaults to the current text
   * @returns {number|null} Exponent for the digit, or null when invalid
   */
  getExponentAt(index, text) {
    const t = text || this.text;
    if (index == null || index < 0 || index >= t.length || !/[0-9]/.test(t[index])) return null;
    const dot = t.indexOf('.');
    if (dot === -1) {
      return (t.length - 1) - index;
    }
    if (index < dot) return (dot - 1) - index;
    if (index > dot) return -(index - dot);
    return null;
  }

  /**
   * Returns the index of the digit at the given decimal exponent.
   * @param {number} exp - Exponent to look up
   * @param {string} [text] - Text to inspect, defaults to the current text
   * @returns {number|null} Digit index, or null when invalid
   */
  getIndexForExponent(exp, text) {
    const t = text || this.text;
    if (exp == null) return null;
    const dot = t.indexOf('.');
    let idx;
    if (dot === -1) {
      idx = (t.length - 1) - exp;
    } else {
      if (exp >= 0) idx = (dot - 1) - exp;
      else idx = dot + (-exp);
    }
    if (idx >= 0 && idx < t.length && /[0-9]/.test(t[idx])) return idx;
    return null;
  }

  /**
   * Finds the digit index whose exponent is closest to the given exponent.
   * @param {number} exp - Target exponent
   * @param {string} [text] - Text to inspect, defaults to the current text
   * @returns {number|null} Closest digit index, or the last digit index
   */
  getNearestIndexForExponent(exp, text) {
    const t = text || this.text;
    let best = null;
    let bestDiff = Infinity;
    for (let i = 0; i < t.length; i++) {
      if (!/[0-9]/.test(t[i])) continue;
      const e = this.getExponentAt(i, t);
      if (e == null) continue;
      const d = Math.abs(e - exp);
      if (d < bestDiff) { bestDiff = d; best = i; }
    }
    return best != null ? best : this.getLastDigitIndex();
  }

  /**
   * Validates characters for numeric input, guarding minus and decimal signs.
   * @param {string} char - The single character to validate
   * @returns {boolean} True when the character may be inserted
   */
  validateCharInput(char) {
    if (char === '-') {
      return this.text.length === 0;
    }

    if (char === '.') {
      return this.decimals > 0 && !this.text.includes('.');
    }

    return super.validateCharInput(char);
  }

  /**
   * Moves cursor left/right across digits, skipping sign and separator.
   * @param {string} dir - 'left' or 'right'
   */
  moveCursor(dir) {
    if (dir === 'left') {
      this.currentIndex = Math.max(0, this.currentIndex - 1);
    } else if (dir === 'right') {
      this.currentIndex = Math.min(this.text.length, this.currentIndex + 1);
    } else {
      super.moveCursor(dir);
    }
    this.clampCursor();
    this.updateCursor();
  }

  /**
   * Inserts a character at the cursor, handling decimal point placement.
   * @param {string} input - Character to insert
   * @returns {void}
   */
  insertCharacter(input) {
    if (input === '.') {
      const moved = this.moveDecimalPoint();
      this.afterEdit();
      if (moved && this.text.includes('.')) {
        this.currentIndex = this.text.indexOf('.') + 1;
        this.clampCursor();
        this.updateCursor();
      }
      return;
    }
    if (/[0-9]/.test(input)) {
      if (!this.validateCharInput(input)) return;
      this.insertDigit(input);
      return;
    }
    super.insertCharacter(input);
    this.afterEdit();
  }

  /**
   * Determines whether the current text represents absolute zero.
   * @returns {boolean} True when the text is just a zero or -0
   */
  isAbsoluteZero() {
    return this.text.length > 0 && parseFloat(this.text) === 0 && !/[1-9]/.test(this.text);
  }

  /**
   * Inserts a digit at the cursor position.
   * @param {string} digit - Digit to insert
   * @returns {void}
   */
  insertDigit(digit) {
    this.clampCursor();
    if (digit !== '0' && this.isAbsoluteZero()) {
      let zeroIndex = -1;
      if (this.currentIndex < this.text.length && this.text[this.currentIndex] === '0') {
        zeroIndex = this.currentIndex;
      } else if (this.currentIndex >= this.text.length) {
        zeroIndex = this.text.lastIndexOf('0');
      }
      if (zeroIndex !== -1) {
        this.text = this.text.slice(0, zeroIndex) + digit + this.text.slice(zeroIndex + 1);
        this.currentIndex = zeroIndex + 1;
        this.afterEdit();
        return;
      }
    }
    const idx = this.currentIndex;
    this.text = this.text.slice(0, idx) + digit + this.text.slice(idx);
    this.currentIndex = idx + 1;
    this.afterEdit();
  }

  /**
   * Inserts or moves a decimal point in the current text.
   * @returns {boolean} True when the text was modified
   */
  moveDecimalPoint() {
    if (this.decimals <= 0) return false;
    const cursor = Math.max(0, Math.min(this.currentIndex, this.text.length));
    const cleaned = this.text.replace('.', '');
    if (cleaned.length === 0) return false;
    const insertAt = Math.min(cursor, cleaned.length);
    if (insertAt === 0) {
      if (cleaned[0] === '-') {
        this.text = '-0.' + cleaned.slice(1);
        this.currentIndex = 2;
      } else {
        this.text = '0.' + cleaned;
        this.currentIndex = 1;
      }
    } else if (insertAt === 1 && cleaned[0] === '-') {
      this.text = '-0.' + cleaned.slice(1);
      this.currentIndex = 2;
    } else {
      this.text = cleaned.slice(0, insertAt) + '.' + cleaned.slice(insertAt);
      this.currentIndex = insertAt;
    }
    return true;
  }

  /**
   * Erases the character at the cursor or clears the text if empty.
   * @returns {void}
   */
  erase() {
    if (this.text.length === 0) return;
    if (this.currentIndex >= this.text.length) {
      this.text = this.text.slice(0, -1);
      this.currentIndex = this.text.length;
    } else {
      this.text = this.text.slice(0, this.currentIndex) + this.text.slice(this.currentIndex + 1);
      this.currentIndex = Math.max(0, this.currentIndex - 1);
    }
    if (this.text === '') {
      this.setValue(this.min, null);
      return;
    }
    this.afterEdit();
  }

  /**
   * Removes redundant leading zeros from the current text.
   * @returns {void}
   */
  trimLeadingZeros() {
    const signLen = this.text[0] === '-' ? 1 : 0;
    const dot = this.text.indexOf('.');
    const intEnd = dot === -1 ? this.text.length : dot;
    let start = signLen;
    while (start < intEnd && this.text[start] === '0') start++;
    let removeCount = 0;
    if (start === intEnd) {
      const intLen = intEnd - signLen;
      if (intLen > 1) {
        removeCount = intLen - 1;
      } else if (intLen === 0 && dot !== -1 && dot === signLen) {
        this.text = this.text.slice(0, signLen) + '0' + this.text.slice(signLen);
        if (this.currentIndex >= signLen) this.currentIndex++;
        return;
      }
    } else {
      removeCount = start - signLen;
    }
    if (removeCount > 0) {
      this.text = this.text.slice(0, signLen) + this.text.slice(signLen + removeCount);
      if (this.currentIndex > signLen) {
        this.currentIndex = Math.max(signLen, this.currentIndex - removeCount);
      }
    }
  }

  /**
   * Removes decimal digits beyond the configured decimal count.
   * @returns {void}
   */
  trimExcessDecimals() {
    if (this.decimals <= 0) {
      const dot = this.text.indexOf('.');
      if (dot !== -1) {
        this.text = this.text.slice(0, dot);
        if (this.currentIndex > dot) this.currentIndex = dot;
      }
      return;
    }
    const dot = this.text.indexOf('.');
    if (dot === -1) return;
    const maxLen = dot + 1 + this.decimals;
    if (this.text.length > maxLen) {
      this.text = this.text.slice(0, maxLen);
      if (this.currentIndex > maxLen) this.currentIndex = maxLen;
    }
  }

  /**
   * Normalizes the text after an edit by trimming zeros/decimals and clamping the cursor.
   * @returns {void}
   */
  afterEdit() {
    this.trimLeadingZeros();
    this.trimExcessDecimals();
    this.clampCursor();
    const value = parseFloat(this.text);
    if (isFinite(value) && (value < this.min || value > this.max)) {
      this.text = this.formatValue(Math.min(this.max, Math.max(this.min, value)));
      this.clampCursor();
    }
    this.updateCursor();
  }

  /**
   * Scales the current value by the given factor and updates the text.
   * @param {number} factor - Scale factor
   * @returns {void}
   */
  scaleValue(factor) {
    const anchor = this.currentIndex < this.text.length && /[0-9]/.test(this.text[this.currentIndex]) ? this.currentIndex : null;
    this.setValue(this.getNumericValue() * factor, anchor);
  }

  /**
   * Finds the digit index near the cursor to adjust.
   * @returns {number} Adjustable digit index, or -1 when none
   */
  findAdjustDigitIndex() {
    const t = this.text;
    for (let i = this.currentIndex; i < t.length; i++) {
      if (/[0-9]/.test(t[i])) return i;
    }
    for (let i = Math.min(this.currentIndex, t.length - 1); i >= 0; i--) {
      if (/[0-9]/.test(t[i])) return i;
    }
    return -1;
  }

  /**
   * Adjusts the value at the cursor's digit by one step in the given direction.
   * @param {number} direction - +1 to increase, -1 to decrease
   * @returns {void}
   */
  adjustAtCursor(direction) {
    this.clampCursor();
    const idx = this.findAdjustDigitIndex();
    if (idx < 0) return;
    const text = this.text;
    const exp = this.getExponentAt(idx, text);
    if (exp == null) return;
    const dot = text.indexOf('.');
    const decimalsCount = dot === -1 ? 0 : text.length - dot - 1;
    const value = parseFloat(text);
    if (!isFinite(value)) return;
    const step = Math.pow(10, exp);
    let next = value + direction * step;
    let clamped = false;
    if (next < this.min) { next = this.min; clamped = true; }
    if (next > this.max) { next = this.max; clamped = true; }
    if (Object.is(next, -0)) next = 0;
    const wasOnDot = this.currentIndex < text.length && text[this.currentIndex] === '.';
    let result = this.formatWithDecimals(next, clamped ? Math.max(decimalsCount, this._countDecimals(next, 0)) : decimalsCount);
    if (dot !== -1 && decimalsCount === 0 && !clamped) result += '.';
    if (Math.abs(parseFloat(result) - next) > 1e-9) result = this.formatValue(next);
    this.text = result;
    if (wasOnDot && this.text.includes('.')) {
      this.currentIndex = this.text.indexOf('.');
    } else {
      let ni = this.getIndexForExponent(exp, this.text);
      if (ni == null) ni = this.getNearestIndexForExponent(exp, this.text);
      this.currentIndex = ni != null ? ni : this.getLastDigitIndex();
    }
    this.clampCursor();
    this.updateCursor();
  }

  /**
   * Handles input: left/right move cursor, up/down adjust by digit place value.
   * @param {object} key - Key event with an optional action string
   * @param {string} input - The character to insert (ignored for actions)
   */
  receiveInput(key, input) {
    if (key.action) {
      switch (key.action) {
        case 'up':
        case 'add':
          this.adjustAtCursor(1);
          return;
        case 'down':
        case 'subtract':
          this.adjustAtCursor(-1);
          return;
        case 'left':
        case 'right':
          this.moveCursor(key.action);
          return;
        case 'enter':
          this.confirm();
          return;
        case 'erase':
          this.erase();
          return;
        case 'double':
          this.scaleValue(2);
          return;
        case 'half':
          this.scaleValue(0.5);
          return;
        case 'clear':
          this.clear();
          return;
      }
      return;
    }

    this.insertCharacter(input);
  }

  /**
   * Increases the value at the cursor's place value.
   */
  increment() {
    this.adjustAtCursor(1);
  }

  /**
   * Decreases the value at the cursor's place value.
   */
  decrement() {
    this.adjustAtCursor(-1);
  }

  /**
   * Sets and displays a value, clamped to range and snapped to step.
   * @param {number} value - The value to set
   * @param {?number} anchorIndex - Digit index whose place value to preserve
   */
  setValue(value, anchorIndex = null) {
    value = this.snapToStep(Math.min(this.max, Math.max(this.min, value)));
    let exp = null;
    if (anchorIndex != null) exp = this.getExponentAt(anchorIndex, this.text);
    const oldIndex = this.currentIndex;
    this.text = this.formatValue(value);
    if (exp != null) {
      let ni = this.getIndexForExponent(exp, this.text);
      if (ni == null) ni = this.getNearestIndexForExponent(exp, this.text);
      this.currentIndex = ni != null ? ni : this.getLastDigitIndex();
    } else if (anchorIndex == null) {
      this.currentIndex = this.text.length;
    } else {
      this.currentIndex = Math.min(oldIndex, this.text.length - 1);
    }
    this.clampCursor();
    this.updateCursor();
  }

  /**
   * Clears the input and sets the value to the minimum.
   * @returns {void}
   */
  clear() {
    this.setValue(this.min, null);
  }

  /**
   * Dispatches the clamped numeric value on onConfirm and destroys the input.
   */
  confirm() {
    const numericValue = this.getNumericValue();
    this.onConfirm.dispatch(numericValue);
    this.destroy();
  }

  /**
   * Dispatches the clamped numeric value on onCancel and destroys the input.
   */
  cancel() {
    const numericValue = this.getNumericValue();
    this.onCancel.dispatch(numericValue);
    this.destroy();
  }
}