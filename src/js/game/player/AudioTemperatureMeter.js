/**
 * @class AudioTemperatureMeter
 * @category Core Game Classes
 * @summary Audio-based tempo meter for dynamic background effects
 * @constructor
 * @param {Phaser.Scene} scene - The Phaser game scene
 * @param {HTMLAudioElement|Object} audioElement - Audio element or WebAudio source
 * @features
 * Volume-based silence detection
 * BPM increase detection for intensity changes
 * Chart note-density detection for intensity changes
 * Chorus detection via global chroma self-similarity (sections that repeat)
 * Stop event awareness
 * Sample section highlighting
 * @description
 * Monitors audio playback and chart data to determine when the music is at a high or low
 * intensity, dispatching signals that drive dynamic visual effects like background animations.
 * Uses chroma self-similarity to find sections of the song that repeat (choruses), plus
 * chart metadata for BPM changes, stops, note density, and the sample section.
 * @example
 * const meter = new AudioTemperatureMeter(scene, audioElement);
 * await meter.prepare();
 * meter.onHighTemperature.add(() => backgroundSprite.playAnimation("intense"));
 * meter.onLowTemperature.add(() => backgroundSprite.playAnimation("calm"));
 */
class AudioTemperatureMeter {
  constructor(scene, audioElement) {
    /** @type {Object} The gameplay scene this meter belongs to */
    this.scene = scene;
    /** @type {HTMLAudioElement|Object|null} Audio source */
    this.audio = audioElement;

    /** @type {Phaser.Signal} Dispatched when the temperature switches to high */
    this.onHighTemperature = new Phaser.Signal();
    /** @type {Phaser.Signal} Dispatched when the temperature switches to low */
    this.onLowTemperature = new Phaser.Signal();

    /** @type {boolean} Whether the meter currently reports a high state */
    this.isHigh = false;
    /** @type {number} Start of the sampled audio section in seconds (chart time) */
    this.sampleStartSec = 9999;
    /** @type {number} End of the sampled audio section in seconds (chart time) */
    this.sampleEndSec = 9999 + 1;
    /** @type {number} Most recently measured BPM value */
    this.lastBPM = 120;
    /** @type {number} Baseline BPM for "elevated" comparison */
    this.baselineBPM = 120;
    /** @type {boolean} Whether the current BPM is elevated above baseline */
    this.bpmElevated = false;
    /** @type {boolean} Whether the meter is inside a chart stop section */
    this.inStop = false;
    /** @type {?number} Time when silence was first detected */
    this.silenceStartTime = null;
    /** @type {?number} Time when silence last finished */
    this.silenceEndTime = null;
    /** @type {Array} Rolling history of recent loudness samples */
    this.volumeHistory = [];

    /** @type {Array<{start:number,end:number}>|null} Cached note-density hot windows */
    this.densityHotWindows = null;
    /** @type {boolean} Whether note-density analysis has been performed */
    this.densityReady = false;

    /** @type {Array<{start:number,end:number,sim:number}>|null} Chorus windows (audio time) */
    this.chorusWindows = null;
    /** @type {boolean} Whether the chroma analysis has completed */
    this.chorusReady = false;
    /** @type {?Promise<boolean>} In-flight chorus analysis */
    this.chorusPromise = null;
    /** @type {boolean} Whether the chroma analysis failed */
    this.chorusFailed = false;

    /** @type {Object} Tunable detection settings for the meter */
    this.config = {
      debug: false,
      ignoreFirstSeconds: 5,
      volumeHistorySize: 10,
      silenceThreshold: 0.05,
      minSilenceSeconds: 0.3,

      // BPM elevated detection
      bpmIncreasePercent: 10,
      bpmIncreaseAbsolute: 20,
      bpmDropHysteresisPercent: 5,

      // Chart note-density detection
      enableDensityDetection: true,
      densityWindowSec: 3.0,
      densityHopSec: 0.5,
      densityFactor: 1.8,
      densityMinNotesPerSec: 2.0,

      // Auto-similarity chorus detection
      enableChorusSimilarity: true,
      chromaHopSec: 0.10,
      chromaSmoothSec: 1.0,

      // Minimum similarity to consider two frames part of a repeat.
      similarityThreshold: 0.80,
      // Hysteresis exit: runs continue while similarity >= this.
      similarityExitThreshold: 0.72,
      // Minimum duration for a repeated section to count as a chorus.
      minRepeatSec: 6.0,
      // A repeat must be at least this far from its source.
      repeatMinLagSec: 6.0,
      // Merge chorus windows separated by less than this.
      chorusMergeGapSec: 3.0,
      // Extend each chorus end by this to cover the tail.
      chorusEndExtendSec: 2.0,

      // Sample start is always hot regardless of detection.
      sampleAlwaysHot: true,

      // Hierarchy: when at least one chorus is detected, only chorus sections
      // are hot, and BPM/density sections are deferred if a chorus is coming.
      chorusOnlyWhenFound: true,
      chorusLookaheadSec: 30.0,

      postSilenceCooldownSeconds: 0.5
    };

    this.init();
    this.setupVolumeDetection();

    if (this.config.debug) {
      this.createDebugText();
    }
  }

  init() {
    if (!this.scene || !this.scene.song) return;

    const chart = this.scene.song.chart;
    this.sampleStartSec = chart.sampleStart || 0;
    const sampleLength = chart.sampleLength || 10;
    this.sampleEndSec = this.sampleStartSec + sampleLength;

    const bpmChanges = chart && Array.isArray(chart.bpmChanges) ? chart.bpmChanges : [];
    if (bpmChanges.length > 0 && typeof bpmChanges[0].bpm === 'number') {
      this.baselineBPM = bpmChanges[0].bpm;
      this.lastBPM = bpmChanges[0].bpm;
    }

    if (this.config.enableDensityDetection) {
      this._prepareDensityWindows();
    }

    if (this.config.debug) {
      console.log("Sample: " + this.sampleStartSec.toFixed(1) +
        "s to " + this.sampleEndSec.toFixed(1) + "s, baseline BPM: " + this.baselineBPM);
    }
  }

  /**
   * Prepares the offline chorus analysis. Call from your scene setup once.
   * @returns {Promise<boolean>}
   */
  prepare() {
    if (this.chorusReady) return Promise.resolve(true);
    if (this.chorusPromise) return this.chorusPromise;

    if (!this.config.enableChorusSimilarity) {
      this.chorusReady = true;
      this.chorusWindows = [];
      return Promise.resolve(true);
    }

    this.chorusPromise = this._prepareChorusAnalysis();
    return this.chorusPromise;
  }

  async _prepareChorusAnalysis() {
    try {
      const chart = this.scene && this.scene.song && this.scene.song.chart;

      let buffer = this.scene && this.scene.audioBuffer ? this.scene.audioBuffer : null;
      if (!buffer) {
        const url = chart && chart.audioUrl;
        if (!url || typeof FileTools === 'undefined' || !FileTools.fetchUrlAsArrayBuffer) {
          this.chorusFailed = true;
          this.chorusReady = true;
          return false;
        }
        const Ctx = window.AudioContext || window.webkitAudioContext;
        if (!Ctx) {
          this.chorusFailed = true;
          this.chorusReady = true;
          return false;
        }
        const arrayBuffer = await FileTools.fetchUrlAsArrayBuffer(url);
        const ctx = new Ctx();
        try {
          buffer = await ctx.decodeAudioData(arrayBuffer.slice(0));
        } finally {
          if (ctx && ctx.state !== 'closed' && typeof ctx.close === 'function') {
            try { ctx.close(); } catch (e) {}
          }
        }
      }

      if (!buffer) {
        this.chorusFailed = true;
        this.chorusReady = true;
        return false;
      }

      const windows = this._detectChorusRepeats(buffer);
      this.chorusWindows = windows;
      this.chorusReady = true;

      if (this.config.debug) {
        console.log("[Chorus] detected windows:", windows);
      }
      return true;
    } catch (error) {
      this.chorusFailed = true;
      this.chorusReady = true;
      if (this.config.debug) console.warn("[Chorus] analysis failed:", error);
      return false;
    }
  }

  /**
   * Detects choruses by self-similarity: any section that strongly repeats
   * another section later in the song is a chorus. Does NOT use the sample
   * as a template (the sample is a preview of arbitrary length and may not
   * even be a chorus).
   *
   * Returns a list of {start, end, sim} in audio time, one per distinct
   * chorus occurrence (all repetitions of the same chorus become separate
   * entries so every repetition fires HIGH).
   */
  _detectChorusRepeats(audioBuffer) {
    const chromaData = this._computeChromaFrames(audioBuffer);
    const { times, chroma, hopSec } = chromaData;
    const n = times.length;
    if (n < 20) return [];

    const duration = times[n - 1];
    const minRepeatFrames = Math.max(2, Math.round(this.config.minRepeatSec / hopSec));
    const minLagFrames = Math.max(2, Math.round(this.config.repeatMinLagSec / hopSec));

    const threshold = this.config.similarityThreshold;
    const exitThreshold = this.config.similarityExitThreshold;
    const belowTolerance = Math.max(1, Math.round(0.5 / hopSec));

    // Inline cosine for speed (12 dims, called millions of times).
    const cosSim = (a, b) => {
      let dot = 0, na = 0, nb = 0;
      for (let k = 0; k < 12; k++) {
        dot += a[k] * b[k];
        na += a[k] * a[k];
        nb += b[k] * b[k];
      }
      if (na < 1e-12 || nb < 1e-12) return 0;
      return dot / Math.sqrt(na * nb);
    };

    // Walk each diagonal offset d, find runs of high similarity.
    // Run [i0, i1] on diagonal d means frames [i0..i1] resemble
    // frames [i0+d..i1+d] — a repeat pair.
    const repeats = [];

    for (let d = minLagFrames; d < n; d++) {
      let active = false;
      let runStart = 0;
      let belowRun = 0;

      const diagLen = n - d;
      for (let i = 0; i < diagLen; i++) {
        const s = cosSim(chroma[i], chroma[i + d]);
        if (!active) {
          if (s >= threshold) {
            active = true;
            runStart = i;
            belowRun = 0;
          }
        } else {
          if (s >= exitThreshold) {
            belowRun = 0;
          } else {
            belowRun++;
            if (belowRun >= belowTolerance) {
              const runEnd = i - belowRun + 1;
              if (runEnd - runStart >= minRepeatFrames) {
                repeats.push({
                  aStart: runStart,
                  aEnd: runEnd,
                  bStart: runStart + d,
                  bEnd: runEnd + d
                });
              }
              active = false;
              belowRun = 0;
            }
          }
        }
      }
      if (active) {
        const runEnd = diagLen - 1;
        if (runEnd - runStart >= minRepeatFrames) {
          repeats.push({
            aStart: runStart,
            aEnd: runEnd,
            bStart: runStart + d,
            bEnd: runEnd + d
          });
        }
      }
    }

    if (repeats.length === 0) {
      // No repeats found — fall back to sample-only hot.
      if (this.config.sampleAlwaysHot) {
        const sampleStart = this._chartTimeToAudioTime(this.sampleStartSec);
        const sampleEnd = this._chartTimeToAudioTime(this.sampleEndSec);
        if (sampleEnd > sampleStart + 1.0) {
          return [{ start: sampleStart, end: sampleEnd, sim: 1 }];
        }
      }
      return [];
    }

    // Each repeat pair marks BOTH sides as chorus sections.
    const rawWindows = [];
    for (const r of repeats) {
      rawWindows.push({ start: times[r.aStart], end: times[r.aEnd] });
      rawWindows.push({ start: times[r.bStart], end: times[r.bEnd] });
    }

    rawWindows.sort((a, b) => a.start - b.start);

    // Merge overlapping or close windows.
    const merged = [];
    for (const w of rawWindows) {
      const last = merged[merged.length - 1];
      if (last && w.start - last.end < this.config.chorusMergeGapSec) {
        last.end = Math.max(last.end, w.end);
      } else {
        merged.push({ start: w.start, end: w.end, sim: 1 });
      }
    }

    // Extend each chorus end to cover the tail.
    for (const w of merged) {
      w.end = Math.min(duration, w.end + this.config.chorusEndExtendSec);
    }

    // Add the sample section as an extra hot window if it doesn't overlap
    // any detected chorus. Sample is always hot (it's the chart anchor).
    if (this.config.sampleAlwaysHot) {
      const sampleStart = this._chartTimeToAudioTime(this.sampleStartSec);
      const sampleEnd = this._chartTimeToAudioTime(this.sampleEndSec);
      if (sampleEnd > sampleStart + 1.0) {
        let overlaps = false;
        for (const w of merged) {
          if (w.start < sampleEnd && w.end > sampleStart) {
            overlaps = true;
            break;
          }
        }
        if (!overlaps) {
          merged.push({ start: sampleStart, end: sampleEnd, sim: 1 });
        }
      }
    }

    // Final merge pass (sample might bridge a gap).
    merged.sort((a, b) => a.start - b.start);
    const final = [];
    for (const w of merged) {
      const last = final[final.length - 1];
      if (last && w.start - last.end < this.config.chorusMergeGapSec) {
        last.end = Math.max(last.end, w.end);
      } else {
        final.push(w);
      }
    }

    return final;
  }

  /**
   * Computes chroma vectors for the whole buffer at `chromaHopSec` intervals.
   * Chroma is 12-dim: one energy per pitch class (C, C#, ..., B), octave-folded.
   */
  _computeChromaFrames(audioBuffer) {
    const sampleRate = audioBuffer.sampleRate;
    const channels = audioBuffer.numberOfChannels || 1;
    const mono = this._downmixMono(audioBuffer, channels);

    const factor = Math.max(1, Math.round(sampleRate / 24000));
    const dsLength = Math.floor(mono.length / factor);
    const ds = new Float32Array(dsLength);
    if (factor === 1) ds.set(mono.subarray(0, dsLength));
    else {
      for (let i = 0; i < dsLength; i++) {
        let sum = 0;
        const start = i * factor;
        for (let k = 0; k < factor; k++) sum += mono[start + k] || 0;
        ds[i] = sum / factor;
      }
    }

    const dsRate = sampleRate / factor;
    const frameSize = 4096;
    const hopSize = Math.max(1, Math.round(dsRate * this.config.chromaHopSec));
    const frameCount = Math.max(
      1, Math.floor((Math.max(ds.length, 1) - frameSize) / hopSize) + 1
    );
    const hopSec = hopSize / dsRate;
    const duration = audioBuffer.duration || (mono.length / sampleRate);

    const timeAt = i => Math.min(duration, Math.max(0, (i * hopSize + frameSize * 0.5) / dsRate));
    const windowFn = this._hannWindow(frameSize);
    const re = new Float64Array(frameSize);
    const im = new Float64Array(frameSize);
    const numBins = (frameSize >> 1) + 1;

    const times = new Float64Array(frameCount);
    const chroma = new Array(frameCount);
    for (let i = 0; i < frameCount; i++) chroma[i] = new Float32Array(12);

    const binHz = dsRate / frameSize;
    const minBin = Math.floor(80 / binHz);
    const maxBin = Math.min(numBins - 1, Math.ceil(2000 / binHz));

    const binPitch = new Int8Array(numBins);
    for (let bin = 0; bin < numBins; bin++) {
      const freq = bin * binHz;
      if (freq < 80) { binPitch[bin] = -1; continue; }
      const semisFromA4 = 12 * Math.log2(freq / 440);
      const pcFromA = Math.round(semisFromA4) % 12;
      const pc = ((pcFromA + 9) % 12 + 12) % 12;
      binPitch[bin] = pc;
    }

    for (let f = 0; f < frameCount; f++) {
      const pos = f * hopSize;
      for (let i = 0; i < frameSize; i++) {
        re[i] = (ds[pos + i] || 0) * windowFn[i];
        im[i] = 0;
      }
      times[f] = timeAt(f);
      this._fft(re, im);

      const c = chroma[f];
      for (let bin = minBin; bin <= maxBin; bin++) {
        const pc = binPitch[bin];
        if (pc < 0) continue;
        const mag = Math.sqrt(re[bin] * re[bin] + im[bin] * im[bin]);
        c[pc] += mag * mag;
      }
      this._normalizeChroma(c);
    }

    // Temporal smoothing of chroma vectors.
    const radius = Math.max(1, Math.round(this.config.chromaSmoothSec / hopSec));
    const smoothed = new Array(frameCount);
    for (let i = 0; i < frameCount; i++) {
      const acc = new Float32Array(12);
      let count = 0;
      for (let j = Math.max(0, i - radius);
           j <= Math.min(frameCount - 1, i + radius); j++) {
        for (let k = 0; k < 12; k++) acc[k] += chroma[j][k];
        count++;
      }
      const inv = 1 / Math.max(1, count);
      for (let k = 0; k < 12; k++) acc[k] *= inv;
      this._normalizeChroma(acc);
      smoothed[i] = acc;
    }

    return { times, chroma: smoothed, hopSec };
  }

  _normalizeChroma(v) {
    let sum = 0;
    for (let i = 0; i < 12; i++) sum += v[i];
    if (sum > 1e-9) {
      const inv = 1 / sum;
      for (let i = 0; i < 12; i++) v[i] *= inv;
    }
  }

  _findFrameAt(times, sec) {
    let lo = 0, hi = times.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (times[mid] < sec) lo = mid + 1; else hi = mid;
    }
    return Math.min(lo, times.length - 1);
  }

  _downmixMono(audioBuffer, channels) {
    const length = audioBuffer.length;
    if (channels === 1) {
      const data = audioBuffer.getChannelData(0);
      const out = new Float32Array(length);
      out.set(data);
      return out;
    }
    const out = new Float32Array(length);
    const left = audioBuffer.getChannelData(0);
    const right = channels > 1 ? audioBuffer.getChannelData(1) : null;
    if (right) {
      for (let i = 0; i < length; i++) out[i] = (left[i] + right[i]) * 0.5;
    } else {
      const inv = 1 / channels;
      for (let c = 0; c < channels; c++) {
        const data = audioBuffer.getChannelData(c);
        for (let i = 0; i < length; i++) out[i] += data[i] * inv;
      }
    }
    return out;
  }

  _hannWindow(size) {
    const w = new Float64Array(size);
    const t = (2 * Math.PI) / Math.max(1, size - 1);
    for (let i = 0; i < size; i++) w[i] = 0.5 - 0.5 * Math.cos(i * t);
    return w;
  }

  _fft(re, im) {
    const n = re.length;
    for (let i = 1, j = 0; i < n; i++) {
      let bit = n >> 1;
      while (j & bit) { j ^= bit; bit >>= 1; }
      j ^= bit;
      if (i < j) {
        let temp = re[i]; re[i] = re[j]; re[j] = temp;
        temp = im[i]; im[i] = im[j]; im[j] = temp;
      }
    }
    for (let len = 2; len <= n; len <<= 1) {
      const angle = -2 * Math.PI / len;
      const wlenRe = Math.cos(angle);
      const wlenIm = Math.sin(angle);
      for (let i = 0; i < n; i += len) {
        let wRe = 1, wIm = 0;
        const half = len >> 1;
        for (let j = 0; j < half; j++) {
          const u = i + j;
          const v = u + half;
          const xRe = re[u], xIm = im[u];
          const yRe = re[v] * wRe - im[v] * wIm;
          const yIm = re[v] * wIm + im[v] * wRe;
          re[u] = xRe + yRe; im[u] = xIm + yIm;
          re[v] = xRe - yRe; im[v] = xIm - yIm;
          const nextRe = wRe * wlenRe - wIm * wlenIm;
          wIm = wRe * wlenIm + wIm * wlenRe;
          wRe = nextRe;
        }
      }
    }
  }

  _chartTimeToAudioTime(chartSec) {
    const chart = this.scene && this.scene.song ? this.scene.song.chart : null;
    const offset = chart && typeof chart.offset === 'number' ? chart.offset : 0;
    const userOffsetSec = this.scene && typeof this.scene.userOffset === 'number'
      ? this.scene.userOffset / 1000 : 0;
    return chartSec - offset + userOffsetSec;
  }

  _prepareDensityWindows() {
    const chart = this.scene && this.scene.song ? this.scene.song.chart : null;
    if (!chart) { this.densityReady = true; this.densityHotWindows = []; return; }

    const difficultyIndex = this.scene &&
      typeof this.scene.difficultyIndex === 'number' ? this.scene.difficultyIndex : 0;
    const difficulty = chart.difficulties && chart.difficulties[difficultyIndex];
    if (!difficulty) { this.densityReady = true; this.densityHotWindows = []; return; }

    const notes = chart.notes && chart.notes[difficulty.type + difficulty.rating];
    if (!Array.isArray(notes) || notes.length === 0) {
      this.densityReady = true; this.densityHotWindows = []; return;
    }

    const offset = chart && typeof chart.offset === 'number' ? chart.offset : 0;
    const userOffsetSec = this.scene && typeof this.scene.userOffset === 'number'
      ? this.scene.userOffset / 1000 : 0;
    const chartToAudio = chartSec => chartSec - offset + userOffsetSec;

    const noteTimes = [];
    for (let i = 0; i < notes.length; i++) {
      const note = notes[i];
      if (!note || note.type === 'M' || typeof note.sec !== 'number') continue;
      noteTimes.push(chartToAudio(note.sec));
    }
    if (noteTimes.length === 0) {
      this.densityReady = true; this.densityHotWindows = []; return;
    }
    noteTimes.sort((a, b) => a - b);

    const first = noteTimes[0];
    const last = noteTimes[noteTimes.length - 1];
    const windowSec = this.config.densityWindowSec;
    const hopSec = this.config.densityHopSec;

    const windowStarts = [];
    const windowDensities = [];
    for (let t = first; t <= last; t += hopSec) {
      const start = t;
      const end = t + windowSec;
      let lo = 0, hi = noteTimes.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (noteTimes[mid] < start) lo = mid + 1; else hi = mid;
      }
      let count = 0;
      for (let j = lo; j < noteTimes.length && noteTimes[j] < end; j++) count++;
      windowStarts.push(start);
      windowDensities.push(count / windowSec);
    }

    if (windowDensities.length === 0) {
      this.densityReady = true; this.densityHotWindows = []; return;
    }

    const sortedDensities = windowDensities.slice().sort((a, b) => a - b);
    const median = sortedDensities[Math.floor(sortedDensities.length * 0.5)];
    const threshold = Math.max(
      median * this.config.densityFactor,
      this.config.densityMinNotesPerSec
    );

    const hotWindows = [];
    let active = false;
    let start = 0;
    for (let i = 0; i < windowDensities.length; i++) {
      const isHot = windowDensities[i] >= threshold;
      if (!active && isHot) {
        active = true;
        start = windowStarts[i];
      } else if (active && !isHot) {
        active = false;
        const endT = windowStarts[i] + windowSec - hopSec;
        if (endT - start >= 1.0) {
          hotWindows.push({ start: start + hopSec, end: endT - hopSec });
        }
      }
    }
    if (active) {
      const endT = windowStarts[windowStarts.length - 1] + windowSec;
      if (endT - start >= 1.0) {
        hotWindows.push({ start: start + hopSec, end: endT - hopSec });
      }
    }

    this.densityHotWindows = hotWindows;
    this.densityReady = true;
  }

  setupVolumeDetection() {
    if (!this.audio) return;
    try {
      const isWebAudioSource = this.audio && typeof this.audio === 'object' &&
        (this.audio.context || this.audio.getOutputNode);
      if (isWebAudioSource) {
        this.audioContext = this.audio.context ||
          (this.scene && this.scene.audioCtx) || null;
        this.analyser = this.audioContext ? this.audioContext.createAnalyser() : null;
        if (!this.analyser) return;
        this.analyser.fftSize = 256;
        this.timeDataArray = new Uint8Array(this.analyser.fftSize);
        const sourceNode = this.audio.getOutputNode
          ? this.audio.getOutputNode() : this.audio.sourceNode;
        if (!sourceNode || !sourceNode.connect) {
          this.analyser = null;
          this.timeDataArray = null;
          return;
        }
        sourceNode.connect(this.analyser);
        this._ownsAudioContext = false;
        this._resumeAudioContext();
        return;
      }

      this.audioContext = new (window.AudioContext || window.webkitAudioContext)();
      this._ownsAudioContext = true;
      this.analyser = this.audioContext.createAnalyser();
      this.analyser.fftSize = 256;
      this.timeDataArray = new Uint8Array(this.analyser.fftSize);
      const source = this.audioContext.createMediaElementSource(this.audio);
      source.connect(this.analyser);
      this.analyser.connect(this.audioContext.destination);
      this._resumeAudioContext();
    } catch (error) {
      this.analyser = null;
      this.timeDataArray = null;
    }
  }

  _resumeAudioContext() {
    if (!this.audioContext || !this.audioContext.resume) return;
    if (this.audioContext.state !== 'suspended') return;
    try {
      const pending = this.audioContext.resume();
      if (pending && pending.catch) pending.catch(function () {});
    } catch (error) {}
  }

  getVolume() {
    if (!this.analyser || !this.timeDataArray) return 0.5;
    if (this.audioContext && this.audioContext.state !== 'running') {
      this._resumeAudioContext();
      return 0.5;
    }
    this.analyser.getByteTimeDomainData(this.timeDataArray);
    let sum = 0;
    for (let i = 0; i < this.timeDataArray.length; i++) {
      const sample = (this.timeDataArray[i] - 128) / 128;
      sum += sample * sample;
    }
    return Math.sqrt(sum / this.timeDataArray.length);
  }

  getCurrentBPM(nowSec) {
    if (!this.scene || !this.scene.player || !this.scene.player.renderer) {
      return this.lastBPM;
    }
    const bpmChanges = this.scene.player.renderer.bpmChanges;
    if (!bpmChanges || bpmChanges.length === 0) return this.lastBPM;
    let currentBPM = bpmChanges[0].bpm;
    for (let i = bpmChanges.length - 1; i >= 0; i--) {
      const change = bpmChanges[i];
      if (change.sec <= nowSec) { currentBPM = change.bpm; break; }
    }
    return currentBPM;
  }

  checkForBPMSpike(nowSec) {
    const currentBPM = this.getCurrentBPM(nowSec);

    if (nowSec <= this.config.ignoreFirstSeconds) {
      this.lastBPM = currentBPM;
      this.bpmElevated = false;
      return;
    }

    if (!this.bpmElevated) {
      const diff = currentBPM - this.baselineBPM;
      const percent = this.baselineBPM > 0 ? (diff / this.baselineBPM) * 100 : 0;
      if (diff >= this.config.bpmIncreaseAbsolute ||
          percent >= this.config.bpmIncreasePercent) {
        this.bpmElevated = true;
        if (this.config.debug) {
          console.log("BPM elevated at " + nowSec.toFixed(1) +
            "s: " + this.baselineBPM + " -> " + currentBPM);
        }
      }
    } else {
      const drop = this.baselineBPM * (this.config.bpmDropHysteresisPercent / 100);
      if (currentBPM <= this.baselineBPM + drop) {
        this.bpmElevated = false;
        if (this.config.debug) {
          console.log("BPM returned to baseline at " + nowSec.toFixed(1) +
            "s: " + currentBPM);
        }
      }
    }

    this.lastBPM = currentBPM;
  }

  checkForSilence(nowSec) {
    const volume = this.getVolume();
    this.volumeHistory.push({ time: nowSec, volume: volume });
    while (this.volumeHistory.length > this.config.volumeHistorySize) {
      this.volumeHistory.shift();
    }

    const isSilent = volume < this.config.silenceThreshold;

    if (isSilent && this.silenceStartTime === null) {
      this.silenceStartTime = nowSec;
    } else if (!isSilent && this.silenceStartTime !== null) {
      const silenceDuration = nowSec - this.silenceStartTime;
      if (silenceDuration >= this.config.minSilenceSeconds) {
        this.silenceEndTime = nowSec;
        if (this.config.debug) {
          console.log("Silence ended at " + nowSec.toFixed(1) +
            "s (duration: " + silenceDuration.toFixed(1) + "s)");
        }
      }
      this.silenceStartTime = null;
    }

    return {
      isSilent,
      silenceDuration: this.silenceStartTime !== null
        ? nowSec - this.silenceStartTime : 0
    };
  }

  checkForStops(nowSec) {
    if (!this.scene || !this.scene.player || !this.scene.player.renderer) {
      this.inStop = false;
      return;
    }
    const stops = this.scene.player.renderer.stops;
    if (!stops || stops.length === 0) { this.inStop = false; return; }

    let inStop = false;
    for (let i = 0; i < stops.length; i++) {
      const stop = stops[i];
      if (nowSec >= stop.sec && nowSec < stop.sec + (stop.len || 0)) {
        inStop = true;
        break;
      }
    }
    this.inStop = inStop;
  }

  _isInDensityHotWindow(nowSec) {
    if (!this.densityHotWindows || this.densityHotWindows.length === 0) return false;
    for (let i = 0; i < this.densityHotWindows.length; i++) {
      const w = this.densityHotWindows[i];
      if (nowSec >= w.start && nowSec <= w.end) return true;
    }
    return false;
  }

  _isInChorusWindow(nowSec) {
    if (!this.chorusWindows || this.chorusWindows.length === 0) return false;
    const audioSec = this._chartTimeToAudioTime(nowSec);
    for (let i = 0; i < this.chorusWindows.length; i++) {
      const w = this.chorusWindows[i];
      if (audioSec >= w.start && audioSec <= w.end) return true;
    }
    return false;
  }

  _chorusWithinNext(nowSec, lookaheadSec) {
    if (!this.chorusWindows || this.chorusWindows.length === 0) return false;
    const audioSec = this._chartTimeToAudioTime(nowSec);
    const horizon = audioSec + lookaheadSec;
    for (let i = 0; i < this.chorusWindows.length; i++) {
      const w = this.chorusWindows[i];
      if (w.start <= audioSec && w.end >= audioSec) return true;
      if (w.start > audioSec && w.start <= horizon) return true;
    }
    return false;
  }

  update(nowSec, beat) {
    if (!this.audio || !this.scene) return;

    this.checkForBPMSpike(nowSec);
    this.checkForStops(nowSec);
    const silence = this.checkForSilence(nowSec);

    const hasChoruses = this.chorusWindows && this.chorusWindows.length > 0;

    let shouldBeHigh = false;
    let reason = "";

    const pastIgnore = nowSec >= this.config.ignoreFirstSeconds;

    if (pastIgnore) {
      // Rule 1: sample section is always hot.
      if (this.config.sampleAlwaysHot &&
          nowSec >= this.sampleStartSec && nowSec <= this.sampleEndSec) {
        shouldBeHigh = true;
        reason = "sample";
      }

      // Rule 2: chorus window (from self-similarity detection).
      if (!shouldBeHigh && this._isInChorusWindow(nowSec)) {
        shouldBeHigh = true;
        reason = "chorus";
      }

      // Rule 3: BPM elevated, deferred if a chorus is coming.
      if (!shouldBeHigh && this.bpmElevated) {
        if (this.config.chorusOnlyWhenFound && hasChoruses &&
            this._chorusWithinNext(nowSec, this.config.chorusLookaheadSec)) {
          reason = "bpm elevated (deferred to chorus)";
        } else {
          shouldBeHigh = true;
          reason = "bpm elevated";
        }
      }

      // Rule 4: note density, same deferral.
      if (!shouldBeHigh && this._isInDensityHotWindow(nowSec)) {
        if (this.config.chorusOnlyWhenFound && hasChoruses &&
            this._chorusWithinNext(nowSec, this.config.chorusLookaheadSec)) {
          reason = "note density (deferred to chorus)";
        } else {
          shouldBeHigh = true;
          reason = "note density";
        }
      }
    }

    // Low overrides — always applied.
    if (silence.isSilent &&
        silence.silenceDuration >= this.config.minSilenceSeconds) {
      shouldBeHigh = false;
      reason = "silence";
    }
    if (this.inStop) {
      shouldBeHigh = false;
      reason = "stop";
    }
    if (shouldBeHigh && !this.isHigh && this.silenceEndTime !== null) {
      if (nowSec - this.silenceEndTime < this.config.postSilenceCooldownSeconds) {
        shouldBeHigh = false;
        reason = "post-silence cooldown";
      }
    }

    if (shouldBeHigh && !this.isHigh) {
      this.isHigh = true;
      this.onHighTemperature.dispatch();
      if (this.config.debug) {
        console.log("HIGH at " + nowSec.toFixed(1) + "s - " + reason);
      }
    } else if (!shouldBeHigh && this.isHigh) {
      this.isHigh = false;
      this.onLowTemperature.dispatch();
      if (this.config.debug) {
        console.log("LOW at " + nowSec.toFixed(1) + "s - " + reason);
      }
    }

    if (this.config.debug) this.updateDebugText(nowSec);
  }

  createDebugText() {
    this.debugText = new Text(4, 50, "", FONTS.default);
    this.debugText.tint = 0x00ff00;
    game.add.existing(this.debugText);
  }

  updateDebugText(nowSec) {
    if (!this.debugText) return;
    let status = this.isHigh ? "HIGH" : "LOW";
    let info = "";

    if (nowSec >= this.sampleStartSec && nowSec <= this.sampleEndSec) info = " SAMPLE";
    if (this.bpmElevated) info += " BPM+";
    if (this._isInChorusWindow(nowSec)) info += " CHORUS";
    if (this._isInDensityHotWindow(nowSec)) info += " DENSE";
    if (this.inStop) info += " STOP";
    if (this.silenceStartTime !== null) {
      info += " SILENCE(" + (nowSec - this.silenceStartTime).toFixed(1) + "s)";
    }

    this.debugText.write(
      "TEMP: " + status + "\n" +
      "TIME: " + nowSec.toFixed(1) + "s" + info +
      " BPM:" + this.getCurrentBPM(nowSec).toFixed(0) +
      " VOL:" + this.getVolume().toFixed(2)
    );
  }

  reset() {
    this.isHigh = false;
    this.bpmElevated = false;
    this.inStop = false;
    this.lastBPM = this.baselineBPM;
    this.silenceStartTime = null;
    this.silenceEndTime = null;
    this.volumeHistory = [];
  }

  getTemperature() { return this.isHigh ? 100 : 0; }
  isTemperatureHigh() { return this.isHigh; }

  destroy() {
    this.onHighTemperature.dispose();
    this.onLowTemperature.dispose();
    if (this._ownsAudioContext && this.audioContext &&
        this.audioContext.state !== 'closed') {
      try { this.audioContext.close(); } catch (e) {}
    }
    if (this.analyser) {
      try { this.analyser.disconnect(); } catch (e) {}
      this.analyser = null;
    }
    if (this.debugText) {
      this.debugText.destroy();
      this.debugText = null;
    }
  }
}