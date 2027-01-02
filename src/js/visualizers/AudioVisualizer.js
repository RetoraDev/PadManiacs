/**
 * @class AudioVisualizer
 * @category Core Game Classes
 * @summary Shows audio frequency spectrum
 * @constructor
 * @param {Object} scene - The Phaser game state scene
 * @param {number} x - Horizontal position
 * @param {number} y - Vertical position
 * @param {number} width - Display width in pixels
 * @param {number} height - Display height in pixels
 * @features
 * Real-time frequency spectrum bars
 * Connects to game audio source through Web Audio API
 * Graceful fallback when audio analysis is unsupported
 * @description
 * Draws vertical bars representing the frequency spectrum of the currently playing audio.
 * Uses the Web Audio API to analyse the game audio element and render the data each frame.
 * @example
 * // Modding usage example
 * const audioViz = new AudioVisualizer(scene, 0, 0, 200, 50);
 * function update() {
 *   audioViz.update();
 * }
 */
class AudioVisualizer extends Visualizer {
  constructor(scene, x, y, width, height) {
    super(scene, x, y, width, height);
    /** @type {AudioContext|null} Web Audio API context for analysis */
    this.audioContext = null;
    /** @type {AnalyserNode|null} Analyser node providing frequency data */
    this.analyser = null;
    /** @type {Uint8Array|null} Buffer holding raw frequency data */
    this.dataArray = null;
    /** @type {number} Length of the frequency data buffer */
    this.bufferLength = 32;
    /** @type {Array} Sprites or metadata for drawn bars */
    this.bars = [];
    /** @type {boolean} Whether AudioTag mode analyzes a decoded buffer instead of a live graph */
    this._offlineMode = false;
    /** @type {AudioBuffer|null} Decoded audio used by offline mode */
    this._offlineBuffer = null;
    /** @type {Float32Array|null} Left channel samples */
    this._offlineLeft = null;
    /** @type {Float32Array|null} Right channel samples */
    this._offlineRight = null;
    /** @type {Float64Array|null} FFT real scratch buffer */
    this._offlineRe = null;
    /** @type {Float64Array|null} FFT imaginary scratch buffer */
    this._offlineIm = null;
    /** @type {Float64Array|null} FFT window coefficients */
    this._offlineWindow = null;
    /** @type {Float32Array|null} Smoothed offline bin values */
    this._offlineSmoothed = null;
    /** @type {number} FFT magnitude normalization factor */
    this._offlineNorm = 16;
    /** @type {boolean} Whether offline smoothing has initialized */
    this._offlineInitialized = false;
    /** @type {boolean} Whether offline decoding has started */
    this._offlineLoading = false;
    this.setupAudioAnalysis();
  }

  /**
   * Creates the Web Audio API context and analyser, connecting it to the scene's audio element.
   */
  setupAudioAnalysis() {
    try {
      const webAudio = this.scene && this.scene.isWebAudio && this.scene.isWebAudio();
      if (webAudio) {
        this.audioContext = this.scene.audioCtx || (this.scene.ensurePlayAudioContext && this.scene.ensurePlayAudioContext());
        this.analyser = this.audioContext.createAnalyser();
        this.analyser.fftSize = 64;
        this.analyser.maxDecibels = -10;
        this.analyser.smoothingTimeConstant = 0.1;
        this.bufferLength = this.analyser.frequencyBinCount;
        this.dataArray = new Uint8Array(this.bufferLength);
        if (this.scene.audioGain) {
          this.sourceNode = this.scene.audioGain;
          this.sourceNode.connect(this.analyser);
          this._silentGain = this.audioContext.createGain();
          this._silentGain.gain.value = 0;
          this.analyser.connect(this._silentGain);
          this._silentGain.connect(this.audioContext.destination);
        }
        this._ownsAudioContext = false;
        this.resumeAudioContext();
        return;
      }

      if (this.scene.audio) {
        this._offlineMode = true;
        this.bufferLength = 32;
        this.dataArray = new Uint8Array(this.bufferLength);
        this.loadOfflineBuffer();
        return;
      }

      this.audioContext = new (window.AudioContext || window.webkitAudioContext)();
      this.analyser = this.audioContext.createAnalyser();
      this.analyser.fftSize = 64;
      this.analyser.maxDecibels = -10;
      this.analyser.smoothingTimeConstant = 0.1;
      this.bufferLength = this.analyser.frequencyBinCount;
      this.dataArray = new Uint8Array(this.bufferLength);
      this._ownsAudioContext = true;
      this.resumeAudioContext();
    } catch (error) {
      console.warn('Audio visualizer not supported:', error);
      this.active = false;
    }
  }

  /**
   * Decodes the current song for AudioTag mode without routing the element through WebAudio.
   */
  async loadOfflineBuffer() {
    if (this._offlineLoading || this._offlineBuffer) return;
    this._offlineLoading = true;
    try {
      const audio = this.scene && this.scene.audio;
      const chart = this.scene && this.scene.song ? this.scene.song.chart : null;
      const url = (chart && chart.audioUrl) || (audio && (audio.currentSrc || audio.src));
      if (!url) {
        this.active = false;
        return;
      }

      let buffer = null;
      const cache = window._playAudioBufferCache;
      if (cache && cache.key === url && cache.buffer) buffer = cache.buffer;
      if (!buffer && this.scene.audioBuffer) buffer = this.scene.audioBuffer;

      if (!buffer) {
        if (typeof FileTools === 'undefined' || !FileTools.fetchUrlAsArrayBuffer) {
          this.active = false;
          return;
        }
        const context = this.scene.ensurePlayAudioContext
          ? this.scene.ensurePlayAudioContext()
          : new (window.AudioContext || window.webkitAudioContext)();
        const arrayBuffer = await FileTools.fetchUrlAsArrayBuffer(url);
        buffer = await context.decodeAudioData(arrayBuffer.slice(0));
        if (window._playAudioBufferCache) {
          window._playAudioBufferCache.key = url;
          window._playAudioBufferCache.buffer = buffer;
        } else {
          window._playAudioBufferCache = { key: url, buffer };
        }
      }

      const fftSize = 64;
      this._offlineBuffer = buffer;
      this._offlineLeft = buffer.getChannelData(0);
      this._offlineRight = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : null;
      this._offlineWindow = StepGenerator._hann(fftSize);
      this._offlineRe = new Float64Array(fftSize);
      this._offlineIm = new Float64Array(fftSize);
      this._offlineSmoothed = new Float32Array(this.bufferLength);
      let windowSum = 0;
      for (let i = 0; i < fftSize; i++) windowSum += this._offlineWindow[i];
      this._offlineNorm = Math.max(1e-6, windowSum / 2);
      this._offlineInitialized = false;
    } catch (error) {
      console.warn('Audio visualizer offline analysis failed:', error);
      this.active = false;
    } finally {
      this._offlineLoading = false;
    }
  }

  /**
   * Computes smoothed frequency bins from the decoded buffer at the audio element position.
   * @returns {boolean} True when bins were updated
   */
  updateOfflineFrequencyData() {
    if (!this._offlineBuffer || !this._offlineLeft) return false;

    const fftSize = 64;
    const half = fftSize >> 1;
    const audio = this.scene && this.scene.audio;
    const time = audio ? (audio.currentTime || 0) : 0;
    const start = Math.floor(time * this._offlineBuffer.sampleRate) - half;
    const length = this._offlineLeft.length;
    const left = this._offlineLeft;
    const right = this._offlineRight;
    const re = this._offlineRe;
    const im = this._offlineIm;
    const windowFn = this._offlineWindow;

    for (let i = 0; i < fftSize; i++) {
      const index = start + i;
      let sample = 0;
      if (index >= 0 && index < length) {
        sample = left[index];
        if (right) sample = (sample + right[index]) * 0.5;
      }
      re[i] = sample * windowFn[i];
      im[i] = 0;
    }

    StepGenerator._fft(re, im);

    for (let bin = 0; bin < half; bin++) {
      const magnitude = Math.sqrt(re[bin] * re[bin] + im[bin] * im[bin]) / this._offlineNorm;
      const db = 20 * Math.log10(Math.max(magnitude, 1e-7));
      const value = Math.max(0, Math.min(255, ((db + 100) / 90) * 255));
      if (!this._offlineInitialized) {
        this._offlineSmoothed[bin] = value;
      } else {
        this._offlineSmoothed[bin] = this._offlineSmoothed[bin] * 0.1 + value * 0.9;
      }
      this.dataArray[bin] = this._offlineSmoothed[bin];
    }

    this._offlineInitialized = true;
    return true;
  }

  /**
   * Resumes a suspended analysis context when permitted by the browser.
   */
  resumeAudioContext() {
    if (!this.audioContext || this.audioContext.state !== 'suspended' || this._resumePending) return;
    this._resumePending = true;
    try {
      const pending = this.audioContext.resume();
      if (pending && pending.then) {
        pending.then(() => { this._resumePending = false; }, () => { this._resumePending = false; });
      } else {
        this._resumePending = false;
      }
    } catch (error) {
      this._resumePending = false;
    }
  }

  /**
   * Fetches frequency data and redraws the spectrum bars each frame.
   */
  update() {
    if (!this.active) return;

    if (this._offlineMode) {
      if (!this.updateOfflineFrequencyData()) return;
    } else {
      if (!this.analyser) return;
      this.resumeAudioContext();
      this.analyser.getByteFrequencyData(this.dataArray);
    }

    this.clear();
    
    // Draw bars
    const barWidth = (this.width / this.bufferLength) * 2;
    let x = 0;
    
    for (let i = 0; i < this.bufferLength / 2; i++) {
      const barHeight = (this.dataArray[i] / 255) * this.height;
      
      if (barHeight > 0) {
        this.graphics.lineStyle(barWidth - 1, 0x0000FF, 0.9);
        this.graphics.moveTo(x, this.height - 1);
        this.graphics.lineTo(x, this.height - barHeight);
      }

      x += barWidth;
    }
  }

  /**
   * Frees the graphics and closes the audio context.
   */
  destroy() {
    super.destroy();
    if (this.analyser) {
      if (this.sourceNode) {
        try { this.sourceNode.disconnect(this.analyser); } catch (e) {}
      }
      try { this.analyser.disconnect(); } catch (e) {}
      this.analyser = null;
    }
    if (this._silentGain) {
      try { this._silentGain.disconnect(); } catch (e) {}
      this._silentGain = null;
    }
    if (this._ownsAudioContext && this.audioContext && this.audioContext.state !== 'closed') {
      try { this.audioContext.close(); } catch (e) {}
    }
    this._offlineBuffer = null;
    this._offlineLeft = null;
    this._offlineRight = null;
    this._offlineRe = null;
    this._offlineIm = null;
    this._offlineWindow = null;
    this._offlineSmoothed = null;
  }
}
