/**
 * @class Visualizer
 * @category Core Game Classes
 * @summary Base class for gameplay visualizers
 * @constructor
 * @param {Object} scene - The Phaser game state scene
 * @param {number} x - Horizontal position
 * @param {number} y - Vertical position
 * @param {number} width - Display width in pixels
 * @param {number} height - Display height in pixels
 * @features
 * Provides graphics object for subclass rendering
 * Active state toggle for enabling and disabling updates
 * Clear and destroy lifecycle methods
 * @description
 * Abstract base class for gameplay visualizers such as accuracy graphs, audio analyzers,
 * and BPM displays. Provides shared positioning, graphics context, and lifecycle management.
 * @example
 * // Modding usage example
 * class MyVisualizer extends Visualizer {
 *   update() {
 *     this.clear();
 *     this.graphics.beginFill(0xFF0000);
 *     this.graphics.drawRect(0, 0, this.width, this.height);
 *     this.graphics.endFill();
 *   }
 * }
 * const viz = new MyVisualizer(scene, 0, 0, 200, 50);
 */
class Visualizer {
  constructor(scene, x, y, width, height) {
    /** @type {Object} The owning Phaser game state scene */
    this.scene = scene;
    /** @type {number} Horizontal position in pixels */
    this.x = x;
    /** @type {number} Vertical position in pixels */
    this.y = y;
    /** @type {number} Display width in pixels */
    this.width = width;
    /** @type {number} Display height in pixels */
    this.height = height;
    /** @type {Phaser.Graphics} Graphics object used for all drawing operations */
    this.graphics = scene.add.graphics(x, y);
    /** @type {boolean} Whether the visualizer is actively updating */
    this.active = true;
  }

  /**
   * Updates the visualizer each frame. Intended to be overridden by subclasses.
   */
  update() {
    // To be implemented by subclasses
  }

  /**
   * Destroys the underlying graphics object and frees resources.
   */
  destroy() {
    this.graphics.destroy();
  }

  /**
   * Clears all drawn content from the graphics object.
   */
  clear() {
    this.graphics.clear();
  }

  /**
   * Normalizes a stored or localized visualizer label to its canonical key.
   * @param {*} value - Stored visualizer setting value
   * @returns {string} One of NONE, BPM, ACCURACY, or AUDIO
   */
  static normalizeType(value) {
    const normalized = String(value || '').trim().toUpperCase();
    switch (normalized) {
      case 'AUDIO':
        return 'AUDIO';
      case 'ACCURACY':
      case 'PRECISION':
      case 'PRECISIÓN':
        return 'ACCURACY';
      case 'BPM':
        return 'BPM';
      case 'NONE':
      case 'NINGUNO':
      case 'NINGUNA':
        return 'NONE';
      default:
        return 'NONE';
    }
  }

  /**
   * Builds a shared analyser tap for an HTML audio element.
   * Keeps one audible media-element source path while analyser branches stay silent.
   * @param {Object} scene - Scene owning the shared audio graph
   * @param {HTMLAudioElement} audioElement - Element to analyse
   * @param {number} fftSize - Analyser FFT size
   * @returns {Object} Shared context, analyser, source, and cleanup handle
   */
  static createMediaElementAnalyser(scene, audioElement, fftSize = 64) {
    if (!audioElement) throw new Error('No audio element');
    const Ctor = window.AudioContext || window.webkitAudioContext;
    let context = scene && scene.ensurePlayAudioContext ? scene.ensurePlayAudioContext() : null;
    let ownsContext = false;

    if (!context) {
      context = (scene && scene._audioAnalysisContext) || new Ctor();
      ownsContext = !scene;
      if (scene) scene._audioAnalysisContext = context;
    }

    let source = scene && scene._audioAnalysisSource;
    if (!source || source.context !== context) {
      source = context.createMediaElementSource(audioElement);
      if (scene) {
        scene._audioAnalysisSource = source;
        if (!scene._audioAnalysisOutputGain) {
          const outputGain = context.createGain();
          outputGain.gain.value = 1;
          source.connect(outputGain);
          outputGain.connect(context.destination);
          scene._audioAnalysisOutputGain = outputGain;
        }
      } else {
        source.connect(context.destination);
      }
    }

    const analyser = context.createAnalyser();
    analyser.fftSize = fftSize;
    const silentGain = context.createGain();
    silentGain.gain.value = 0;
    source.connect(analyser);
    analyser.connect(silentGain);
    silentGain.connect(context.destination);

    return { context, analyser, source, silentGain, ownsContext };
  }
}
