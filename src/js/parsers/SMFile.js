/**
 * @class SMFile
 * @category Parser Classes
 * @summary StepMania .SM file parsing and generation
 * @constructor
 * @features
 * Parses .SM content from local (baseUrl) or external (file map) sources
 * Generates complete .SM file content from internal song data
 * Converts beat positions to seconds accounting for BPM changes and stops
 * Handles freeze/hold tail generation and adaptive measure resolution
 * @description
 * SMFile is a static utility that both parses StepMania .SM files into the
 * internal song data format and serializes song data back to .SM text.
 * Parsing uses a source adapter: pass { baseUrl } for bundled/local songs,
 * { files } for external/imported files, or { files, baseUrl } for ZIP-
 * extracted content where filenames resolve through a file map.
 */
class SMFile {
  /**
   * Parses raw .SM file content into the internal song data structure.
   * @param {string} smContent - Raw .SM file text
   * @param {Object} [source={}] - Source adapter
   * @param {string} [source.baseUrl=''] - Base URL/path for local file resolution
   * @param {Object} [source.files=null] - Map of lowercase filename to File/object for external resolution
   * @param {Function} [source.resolveFile] - Optional custom resolver (filename, source) -> {url, file}
   * @returns {Promise<Object>} Parsed song data object
   */
  static async parse(smContent, source = {}) {
    /**
     * Original implentation by @SArpnt
     * GitHub: https://github.com/SArpnt/stepmania-js
     */
     
    const src = {
      baseUrl: source.baseUrl || '',
      files: source.files || null,
      resolveFile: source.resolveFile || null
    };
    const isExternal = !!src.files;
    try { if (typeof game !== 'undefined' && game.onSongLoad) game.onSongLoad.dispatch(smContent, { type: isExternal ? 'parser_external' : 'parser_local', baseUrl: src.baseUrl }); } catch (e) {}

    let sm = String(smContent || '')
      .replace(/\/\/.*/g, '')
      .replace(/\r?\n|\r/g, '')
      .split(';');

    for (let i = sm.length - 1; i >= 0; i -= 1) {
      if (sm[i]) {
        sm[i] = sm[i].split(/:/g);
        for (let p in sm[i]) sm[i][p] = sm[i][p].trim();
      } else sm.splice(i, 1);
    }

    const out = {
      bpmChanges: [],
      stops: [],
      notes: {},
      backgrounds: [],
      banner: '',
      bannerUrl: '',
      difficulties: [],
      background: '',
      backgroundUrl: '',
      cdtitle: '',
      cdtitleUrl: '',
      lyrics: '',
      lyricsContent: null,
      audioUrl: null,
      videoUrl: null,
      sampleStart: 0,
      sampleLength: 10
    };
    if (isExternal) out.files = src.files;
    const hasBaseUrl = source.baseUrl != null;
    if (hasBaseUrl) {
      out.baseUrl = src.baseUrl ? (src.baseUrl.endsWith('/') ? src.baseUrl : src.baseUrl + '/') : '';
      out.fileUrls = {};
    }

    const steps = {};
    for (let i in sm) {
      const p = sm[i];
      switch (p[0]) {
        case '#TITLE': out.title = p[1]; break;
        case '#SUBTITLE': out.subtitle = p[1]; break;
        case '#ARTIST': out.artist = p[1]; break;
        case '#TITLETRANSLIT': out.titleTranslit = p[1]; break;
        case '#SUBTITLETRANSLIT': out.subtitleTranslit = p[1]; break;
        case '#ARTISTTRANSLIT': out.artistTranslit = p[1]; break;
        case '#GENRE': out.genre = p[1]; break;
        case '#CREDIT': out.credit = p[1]; break;
        case '#SAMPLESTART': if (p[1]) out.sampleStart = parseFloat(p[1]); break;
        case '#SAMPLELENGTH': if (p[1]) out.sampleLength = parseFloat(p[1]); break;
        case '#OFFSET': out.offset = Number(p[1]); break;
        case '#BANNER': {
          if (p[1]) {
            out.banner = p[1];
            const resolved = SMFile.resolveMedia(p[1], src, out);
            if (resolved) out.bannerUrl = resolved.url;
          }
          break;
        }
        case '#BACKGROUND': {
          if (p[1]) {
            out.background = p[1];
            const resolved = SMFile.resolveMedia(p[1], src, out);
            if (resolved) out.backgroundUrl = resolved.url;
          }
          break;
        }
        case '#CDTITLE': {
          if (p[1]) {
            out.cdtitle = p[1];
            const resolved = SMFile.resolveMedia(p[1], src, out);
            if (resolved) out.cdtitleUrl = resolved.url;
          }
          break;
        }
        case '#MUSIC': {
          if (p[1]) {
            out.audio = p[1];
            const resolved = SMFile.resolveMedia(p[1], src, out);
            if (resolved) out.audioUrl = resolved.url;
          }
          break;
        }
        case '#LYRICSPATH': {
          if (p[1]) {
            out.lyrics = p[1];
            const resolved = SMFile.resolveMedia(p[1], src, out, { forLyrics: true });
            if (resolved) {
              out.lyricsContent = resolved.file ? await SMFile.readFileContent(resolved.file) : await SMFile.loadTextFile(resolved.url);
              if (out.fileUrls && resolved.url) out.fileUrls[out.lyrics.toLowerCase()] = resolved.url;
            }
          }
          break;
        }
        case '#BGCHANGES': {
          if (p[1]) {
            p[1].split(',').forEach(entry => {
              entry = entry.trim();
              if (!entry) return;
              const parts = entry.split('=').filter(x => x !== '');
              if (parts.length < 6) return;
              const bgEntry = {
                beat: parseFloat(parts[0]),
                file: parts[1],
                opacity: parseFloat(parts[2]),
                fadeIn: parseInt(parts[3]) || 0,
                fadeOut: parseInt(parts[4]) || 0,
                effect: parseInt(parts[5]) || 0,
                type: 'image',
                startTime: 0,
                duration: 0
              };
              if (bgEntry.file) {
                const ext = bgEntry.file.split('.').pop().toLowerCase();
                bgEntry.type = VIDEO_EXTENSIONS.includes(ext) ? 'video' : 'image';
                const resolved = SMFile.resolveMedia(bgEntry.file, src, out);
                if (resolved) bgEntry.url = resolved.url;
              }
              if (parts.length > 6) {
                bgEntry.duration = parseFloat(parts[6]) || 0;
                bgEntry.startTime = parseFloat(parts[7]) || 0;
              }
              out.backgrounds.push(bgEntry);
            });
          }
          break;
        }
        case '#BPMS': {
          let bx = p[1].split(',');
          bx = bx.filter(i => /=/.exec(i));
          for (let j in bx) {
            const v = bx[j].split('=');
            bx[j] = { beat: Number(v[0]), bpm: Number(v[1]) };
          }
          out.bpmChanges = out.bpmChanges.concat(bx);
          break;
        }
        case '#STOPS': {
          let bx = p[1].split(',');
          bx = bx.filter(i => i.includes('='));
          for (let j in bx) {
            const v = bx[j].split('=');
            bx[j] = { beat: Number(v[0]), len: Number(v[1]) };
          }
          out.stops = out.stops.concat(bx);
          break;
        }
        case '#NOTES':
          if (SUPPORTED_GAME_MODES.includes(String(p[1]).toLowerCase())) {
            steps[p[3] + p[4]] = p[6].split(',');
            out.difficulties.push({ author: p[2], type: p[3], rating: p[4] });
          }
          break;
      }
    }

    out.bpmChanges.sort((a, b) => a.beat - b.beat);
    if (out.bpmChanges.length === 0 || out.bpmChanges[0].beat !== 0) throw 'No starting bpm';
    out.bpmChanges[0].sec = 0;
    for (let i = 1; i < out.bpmChanges.length; i++) out.bpmChanges[i].sec = SMFile.beatToSec(out.bpmChanges, out.stops, out.bpmChanges[i].beat);
    for (let i = 0; i < out.stops.length; i++) out.stops[i].sec = SMFile.beatToSec(out.bpmChanges, out.stops, out.stops[i].beat);

    for (let key in steps) {
      const unfinHolds = [null, null, null, null];
      out.notes[key] = [];
      for (let m in steps[key]) {
        steps[key][m] = steps[key][m].trim();
        if (steps[key][m].length % 4) throw `Invalid length on measure ${m}, length is ${steps[key][m].length}`;
        steps[key][m] = steps[key][m].match(/(.{4})/g);
        const t = steps[key][m].length;
        for (let l in steps[key][m]) {
          const nt = steps[key][m][l];
          const note = [{}, {}, {}, {}];
          const b = m * 4 + (l / t) * 4;
          for (let c = 0; c < note.length; c++) {
            switch (nt[c]) {
              case '3':
                if (unfinHolds[c] == null) {
                  console.warn('hold end without any hold before');
                } else {
                  const idx = out.notes[key][unfinHolds[c]];
                  idx.beatEnd = b;
                  idx.beatLength = b - idx.beat;
                  idx.secEnd = SMFile.beatToSec(out.bpmChanges, out.stops, b);
                  idx.secLength = SMFile.beatToSec(out.bpmChanges, out.stops, b) - SMFile.beatToSec(out.bpmChanges, out.stops, idx.beat);
                }
                unfinHolds[c] = null;
              case '0':
                note[c] = null;
                continue;
              case '4':
              case '2':
                if (unfinHolds[c]) console.warn('new hold started before last ended');
                unfinHolds[c] = out.notes[key].length + c;
              case '1':
              case 'M':
                note[c].type = nt[c];
                break;
              default:
                console.warn(`invalid note type ${nt[c]}, ignored`);
                note[c] = null;
                continue;
            }
            note[c].beat = b;
            note[c].sec = SMFile.beatToSec(out.bpmChanges, out.stops, b);
            note[c].column = c;
          }
          out.notes[key] = out.notes[key].concat(note);
        }
      }
      out.notes[key] = out.notes[key].filter(i => i !== null);
    }

    return out;
  }

  /**
   * Resolves a media filename through a custom resolver, file map, or base URL.
   * @param {string} filename - Media filename referenced by the .SM file
   * @param {Object} source - Source adapter containing baseUrl, files, and/or resolveFile
   * @param {Object} [out] - Parsed song object receiving resolved file URL mappings
   * @param {Object} [opts={}] - Resolution options
   * @param {boolean} [opts.forLyrics=false] - Skip storing the URL in out.fileUrls
   * @returns {Object|null} Object with url and file properties, or null if unresolved
   */
  static resolveMedia(filename, source, out, opts = {}) {
    if (!filename) return null;
    if (source.resolveFile) {
      const custom = source.resolveFile(filename, source, out, opts);
      if (custom) return custom;
    }
    if (source.files) {
      const file = source.files[String(filename).toLowerCase()];
      if (!file) return null;
      let url = '';
      if (file.localURL) url = file.localURL;
      else if (file.nativeURL) url = file.nativeURL;
      else {
        try { url = URL.createObjectURL(file); }
        catch (e) { url = file.localURL || file.nativeURL || ''; }
      }
      if (typeof url === 'string') {
        url = url.replace('cdvfile://', 'file://').replace('localhost/persistent/', '/storage/emulated/0/');
      }
      return { url, file };
    }
    if (source.baseUrl != null) {
      const baseUrl = source.baseUrl ? (source.baseUrl.endsWith('/') ? source.baseUrl : source.baseUrl + '/') : '';
      const url = SMFile.resolveFileUrl(filename, baseUrl);
      if (out && out.fileUrls && !opts.forLyrics) out.fileUrls[String(filename).toLowerCase()] = url;
      return { url, file: null };
    }
    return null;
  }

  /**
   * Loads text content from a URL through FileTools.
   * @param {string} url - URL to fetch
   * @returns {Promise<string|null>} Resolves with the text content or null on failure
   */
  static async loadTextFile(url) { return FileTools.loadTextFile(url); }

  /**
   * Reads the text content of a File object through FileTools.
   * @param {File|Object} file - File object to read
   * @returns {Promise<string>} Resolves with the text content
   */
  static async readFileContent(file) { return FileTools.readTextFile(file); }

  /**
   * Builds a resolvable URL from a filename and optional base URL.
   * @param {string} filename - Filename or absolute URL
   * @param {string} baseUrl - Base URL to prepend for relative filenames
   * @returns {string} Resolved filename or URL
   */
  static resolveFileUrl(filename, baseUrl) {
    if (!filename) return '';
    if (filename.startsWith('http://') || filename.startsWith('https://') || filename.startsWith('//') || filename.startsWith('file://') || filename.startsWith('blob:') || filename.startsWith('data:')) return filename;
    if (baseUrl != null && baseUrl !== '' && !filename.startsWith('/')) return (baseUrl.endsWith('/') ? baseUrl : baseUrl + '/') + filename;
    if (baseUrl === '' && !filename.startsWith('/')) return filename;
    return filename;
  }

  /**
   * Finds the BPM change active at the given beat or second value.
   * @param {Array<Object>} bpmChanges - Sorted BPM change entries
   * @param {number} time - Beat or second value to look up
   * @param {string} valueType - Entry property to compare ('beat' or 'sec')
   * @returns {Object|undefined} BPM change active at the requested time
   */
  static getLastBpm(bpmChanges, time, valueType) {
    return bpmChanges.find((e, i, a) => i + 1 == a.length || a[i + 1][valueType] >= time);
  }

  /**
   * Converts a beat position to seconds using BPM changes and stops.
   * @param {Array<Object>} bpmChanges - BPM change entries
   * @param {Array<Object>} stops - Stop entries
   * @param {number} beat - Beat position to convert
   * @returns {number} Time in seconds at the given beat
   */
  static beatToSec(bpmChanges, stops, beat) {
    if (!bpmChanges || bpmChanges.length === 0) return beat;
    const b = SMFile.getLastBpm(bpmChanges, beat, 'beat');
    let x = ((beat - b.beat) / b.bpm) * 60 + b.sec;
    const s = stops.filter(({ beat: i }) => i >= b.beat && i < beat).map(i => i.len);
    for (let i in s) x += s[i];
    return x;
  }

  /**
   * Generates the complete .SM file string from song data.
   * @param {Object} songData - The internal song data object
   * @returns {string} The full .SM file content
   */
  static generateSM(songData) {
    let smContent = '';

    smContent += `#TITLE:${songData.title || ''};\n`;
    smContent += `#SUBTITLE:${songData.subtitle || ''};\n`;
    smContent += `#ARTIST:${songData.artist || ''};\n`;
    smContent += `#TITLETRANSLIT:${songData.titleTranslit || ''};\n`;
    smContent += `#SUBTITLETRANSLIT:${songData.subtitleTranslit || ''};\n`;
    smContent += `#ARTISTTRANSLIT:${songData.artistTranslit || ''};\n`;
    smContent += `#GENRE:${songData.genre || ''};\n`;
    smContent += `#CREDIT:${songData.credit || ''};\n`;
    smContent += `#BANNER:${FileTools.getFilename(songData.banner)};\n`;
    smContent += `#BACKGROUND:${FileTools.getFilename(songData.background)};\n`;
    smContent += `#LYRICSPATH:${songData.lyrics || ''};\n`;
    smContent += `#CDTITLE:${FileTools.getFilename(songData.cdtitle)};\n`;
    smContent += `#MUSIC:${FileTools.getFilename(songData.audio)};\n`;
    smContent += `#OFFSET:${(songData.offset || 0).toFixed(6)};\n`;
    smContent += `#SAMPLESTART:${(songData.sampleStart || 0).toFixed(6)};\n`;
    smContent += `#SAMPLELENGTH:${(songData.sampleLength || 10).toFixed(6)};\n`;

    if (songData.bpmChanges && songData.bpmChanges.length > 0) {
      smContent += `#BPMS:${songData.bpmChanges.map(bpm => `${bpm.beat.toFixed(6)}=${bpm.bpm.toFixed(6)}`).join(',')};\n`;
    } else {
      smContent += `#BPMS:0.000=120.000;\n`;
    }

    if (songData.stops && songData.stops.length > 0) {
      smContent += `#STOPS:${songData.stops.map(stop => `${stop.beat.toFixed(6)}=${stop.len.toFixed(6)}`).join(',')};\n`;
    } else {
      smContent += `#STOPS:;\n`;
    }

    if (songData.backgrounds && songData.backgrounds.length > 0) {
      const bgChanges = songData.backgrounds.map(bg =>
        `${bg.beat.toFixed(6)}=${bg.file || ''}=${bg.opacity || 1}=${bg.fadeIn || 0}=${bg.fadeOut || 0}=${bg.effect || 0}`
      ).join(',');
      smContent += `#BGCHANGES:${bgChanges};\n`;
    } else {
      smContent += `#BGCHANGES:;\n`;
    }

    if (songData.difficulties && songData.notes) {
      songData.difficulties.forEach(diff => {
        const diffKey = diff.type + diff.rating;
        const notes = songData.notes[diffKey];
        if (notes) smContent += this.generateNotesSection(diff, notes);
      });
    }

    return smContent;
  }

  /**
   * Generates the #NOTES section for one difficulty.
   * @param {Object} difficulty - Difficulty descriptor with type and rating
   * @param {Array<Object>} notes - Note objects belonging to the difficulty
   * @returns {string} Complete #NOTES section text
   */
  static generateNotesSection(difficulty, notes) {
    const processedNotes = this.processFreezeNotes(notes);
    let notesContent = `#NOTES:\n`;
    notesContent += `     dance-single:\n`;
    notesContent += `     :\n`;
    notesContent += `     ${difficulty.type}:\n`;
    notesContent += `     ${difficulty.rating}:\n`;
    notesContent += `     0.000000:\n`;

    const measures = { 0: [] };
    let lastMeasure = 0;
    processedNotes.forEach(note => {
      const measure = Math.floor(note.beat / 4);
      if (!measures[measure]) measures[measure] = [];
      lastMeasure = measure;
      measures[measure].push(note);
    });
    for (let i = 0; i <= lastMeasure; i++) if (!measures[i]) measures[i] = [i];
    const measureNumbers = Object.keys(measures).map(Number).sort((a, b) => a - b);
    measureNumbers.forEach((measureNum, index) => {
      notesContent += this.convertMeasureToSM(measures[measureNum], measureNum);
      notesContent += index < measureNumbers.length - 1 ? '\n,\n' : '\n;\n';
    });
    return notesContent;
  }

  /**
   * Returns a copy of the notes with hold/freeze tail notes appended.
   * @param {Array<Object>} notes - Note objects to process
   * @returns {Array<Object>} Sorted note list including generated tail notes
   */
  static processFreezeNotes(notes) {
    const processedNotes = [...notes];
    const freezeTails = [];
    notes.forEach(note => {
      if ((note.type === '2' || note.type === '4') && note.beatEnd !== undefined && note.beatLength !== undefined) {
        freezeTails.push({ type: '3', beat: note.beatEnd, sec: note.secEnd, column: note.column });
      }
    });
    processedNotes.push(...freezeTails);
    processedNotes.sort((a, b) => a.beat - b.beat);
    return processedNotes;
  }

  /**
   * Converts notes in a measure to StepMania row text.
   * @param {Array<Object>} notes - Notes inside the measure
   * @param {number} measureNum - Measure number being rendered
   * @returns {string} Newline-separated row text for the measure
   */
  static convertMeasureToSM(notes, measureNum) {
    const normalizedNotes = notes.map(note => ({ ...note, beatInMeasure: note.beat - (measureNum * 4) }));
    const beatPositions = normalizedNotes.map(n => n.beatInMeasure);
    const uniquePositions = Array.from(new Set(beatPositions)).sort((a, b) => a - b);
    if (uniquePositions.length === 0) return '0000\n0000\n0000\n0000';

    let smallestResolution = 4;
    for (const position of uniquePositions) {
      const resolution = this.getBeatResolution(position);
      if (resolution < smallestResolution) smallestResolution = resolution;
    }
    let requiredRowsPerBeat = Math.ceil(1 / smallestResolution);
    const standardResolutions = [
      { rowsPerBeat: 1, totalRows: 4 }, { rowsPerBeat: 2, totalRows: 8 }, { rowsPerBeat: 3, totalRows: 12 },
      { rowsPerBeat: 4, totalRows: 16 }, { rowsPerBeat: 6, totalRows: 24 }, { rowsPerBeat: 8, totalRows: 32 },
      { rowsPerBeat: 12, totalRows: 48 }, { rowsPerBeat: 16, totalRows: 64 }, { rowsPerBeat: 24, totalRows: 96 },
      { rowsPerBeat: 48, totalRows: 192 }
    ];
    let selectedResolution = standardResolutions[0];
    for (const res of standardResolutions) if (res.rowsPerBeat >= requiredRowsPerBeat) { selectedResolution = res; break; }
    if (requiredRowsPerBeat > 48) {
      const customRowsPerMeasure = Math.min(999, Math.ceil(4 / smallestResolution));
      return this.generateCustomResolutionMeasure(normalizedNotes, customRowsPerMeasure);
    }
    const totalRows = selectedResolution.totalRows;
    const rowsPerBeat = selectedResolution.rowsPerBeat;
    const rowArray = new Array(totalRows);
    for (let i = 0; i < totalRows; i++) rowArray[i] = '0000';
    normalizedNotes.forEach(note => {
      const rowIndex = Math.round(note.beatInMeasure * rowsPerBeat);
      if (rowIndex >= 0 && rowIndex < totalRows) {
        const chars = rowArray[rowIndex].split('');
        chars[note.column] = note.type;
        rowArray[rowIndex] = chars.join('');
      }
    });
    return rowArray.join('\n');
  }

  /**
   * Finds the smallest standard beat resolution that represents a beat offset.
   * @param {number} beat - Beat offset within the measure
   * @returns {number} Resolution value used for row generation
   */
  static getBeatResolution(beat) {
    const divisions = [1, 2, 4, 8, 12, 16, 24, 32, 48, 64, 96, 128, 192];
    for (const division of divisions) if (this.isBeatDivision(beat, division)) return 4 / division;
    return 4 / divisions[divisions.length - 1];
  }

  /**
   * Checks whether a beat offset aligns with a given division.
   * @param {number} beat - Beat offset within the measure
   * @param {number} division - Division value to test
   * @returns {boolean} True when the beat aligns with the division
   */
  static isBeatDivision(beat, division) {
    const epsilon = 0.0001;
    const remainder = (beat * division) % 4;
    return Math.abs(remainder) < epsilon || Math.abs(remainder - 4) < epsilon;
  }

  /**
   * Renders a measure using a custom row count when standard resolutions are insufficient.
   * @param {Array<Object>} notes - Normalized notes with beatInMeasure offsets
   * @param {number} totalRows - Total rows to generate for the measure
   * @returns {string} Newline-separated row text for the measure
   */
  static generateCustomResolutionMeasure(notes, totalRows) {
    const rowsPerBeat = totalRows / 4;
    const rowArray = new Array(totalRows);
    for (let i = 0; i < totalRows; i++) rowArray[i] = '0000';
    notes.forEach(note => {
      const rowIndex = Math.round(note.beatInMeasure * rowsPerBeat);
      if (rowIndex >= 0 && rowIndex < totalRows) {
        const chars = rowArray[rowIndex].split('');
        chars[note.column] = note.type;
        rowArray[rowIndex] = chars.join('');
      }
    });
    return rowArray.join('\n');
  }
}
