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
   * Parses raw StepMania chart content into the internal song data structure.
   * @param {string} smContent - Raw chart file text
   * @param {Object} [source={}] - Source adapter
   * @param {string} [source.baseUrl=''] - Base URL/path for local file resolution
   * @param {Object} [source.files=null] - Map of lowercase filename to File/object for external resolution
   * @param {Function} [source.resolveFile] - Optional custom resolver (filename, source) -> {url, file}
   * @param {string} [format=''] - Explicit chart format or extension
   * @returns {Promise<Object>} Parsed song data object
   */
  static async parse(smContent, source = {}, format = '') {
    const src = {
      baseUrl: source.baseUrl || '',
      files: source.files || null,
      resolveFile: source.resolveFile || null,
      chartFileName: source.chartFileName || '',
      skipMediaFallback: !!source.skipMediaFallback,
      loadText: source.loadText || null,
      fileNames: source.fileNames || null
    };
    const isExternal = !!src.files;
    try { if (typeof game !== 'undefined' && game.onSongLoad) game.onSongLoad.dispatch(smContent, { type: isExternal ? 'parser_external' : 'parser_local', baseUrl: src.baseUrl }); } catch (e) {}
    const resolvedFormat = SMFile.detectChartFormat(smContent, format);
    const entries = SMFile.parseMSD(smContent, resolvedFormat !== 'dwi');
    if (resolvedFormat === 'dwi') {
      const out = await SMFile.parseDWIEntries(entries, source, src);
      if (!src.skipMediaFallback) await SMFile.applyDWICompanionMedia(out, source, src);
      return out;
    }
    return SMFile.parseSMOrSSCEntries(entries, source, src, resolvedFormat);
  }

  static normalizeChartExtension(value) {
    return String(value || '').trim().replace(/^\./, '').toLowerCase();
  }

  static getSupportedChartExtensions() {
    const configured = (typeof window !== 'undefined' && Array.isArray(window.SUPPORTED_CHART_EXTENSIONS))
      ? window.SUPPORTED_CHART_EXTENSIONS
      : ['sm', 'ssc', 'dwi'];
    const result = [];
    for (const value of configured) {
      const extension = SMFile.normalizeChartExtension(value);
      if (extension && !result.includes(extension)) result.push(extension);
    }
    return result;
  }

  static sanitizeChartFormatPriority(priority) {
    const supported = SMFile.getSupportedChartExtensions();
    const result = [];
    if (Array.isArray(priority)) {
      for (const value of priority) {
        const extension = SMFile.normalizeChartExtension(value);
        if (supported.includes(extension) && !result.includes(extension)) result.push(extension);
      }
    }
    for (const extension of supported) {
      if (!result.includes(extension)) result.push(extension);
    }
    return result;
  }

  static getChartFormatPriority() {
    let configured = null;
    if (typeof Account !== 'undefined' && Account && Account.settings) {
      configured = Account.settings.chartFormatPriority;
    }
    return SMFile.sanitizeChartFormatPriority(configured);
  }

  static getChartFileExtension(fileName) {
    const match = /\.([^./\\]+)$/.exec(String(fileName || ''));
    return match ? SMFile.normalizeChartExtension(match[1]) : '';
  }

  static isChartFile(fileName) {
    return SMFile.getSupportedChartExtensions().includes(SMFile.getChartFileExtension(fileName));
  }

  static sortChartFileNames(fileNames) {
    const priority = SMFile.getChartFormatPriority();
    return Array.from(fileNames || [])
      .map((name, index) => ({
        name,
        index,
        priority: priority.indexOf(SMFile.getChartFileExtension(name))
      }))
      .filter(entry => entry.priority !== -1)
      .sort((a, b) => a.priority - b.priority || a.index - b.index)
      .map(entry => entry.name);
  }

  static pickChartFileName(fileNames) {
    const sorted = SMFile.sortChartFileNames(fileNames);
    return sorted.length ? sorted[0] : null;
  }

  static detectChartFormat(content, format = '') {
    const explicit = SMFile.normalizeChartExtension(format);
    if (['sm', 'ssc', 'dwi'].includes(explicit)) return explicit;
    const text = String(content || '');
    if (/#NOTEDATA\s*:/i.test(text) || /#VERSION\s*:/i.test(text)) return 'ssc';
    if (/#(SINGLE|DOUBLE|COUPLE|SOLO)\s*:/i.test(text)) return 'dwi';
    return 'sm';
  }

  static isSupportedGameMode(mode) {
    const normalized = String(mode || '').trim().toLowerCase();
    return typeof SUPPORTED_GAME_MODES !== 'undefined' && SUPPORTED_GAME_MODES.includes(normalized);
  }

  static normalizeDifficultyName(value) {
    const name = String(value || '').trim();
    const aliases = {
      beginner: 'Beginner',
      easy: 'Easy',
      basic: 'Easy',
      light: 'Easy',
      medium: 'Medium',
      another: 'Medium',
      trick: 'Medium',
      standard: 'Medium',
      difficult: 'Medium',
      hard: 'Hard',
      ssr: 'Hard',
      maniac: 'Hard',
      heavy: 'Hard',
      challenge: 'Challenge',
      smaniac: 'Challenge',
      expert: 'Challenge',
      oni: 'Challenge',
      edit: 'Edit'
    };
    return aliases[name.toLowerCase()] || name || 'Edit';
  }

  static parseMSD(content, unescape = true) {
    const text = String(content || '');
    const values = [];
    let params = null;
    let current = '';
    let reading = false;
    let i = 0;
    while (i < text.length) {
      if (text[i] === '/' && text[i + 1] === '/') {
        while (i < text.length && text[i] !== '\n' && text[i] !== '\r') i++;
        continue;
      }
      const char = text[i];
      if (reading && char === '#') {
        let j = i - 1;
        let firstOnLine = true;
        while (j >= 0 && text[j] !== '\n' && text[j] !== '\r') {
          if (text[j] !== ' ' && text[j] !== '\t') {
            firstOnLine = false;
            break;
          }
          j--;
        }
        if (firstOnLine) {
          params.push(current);
          values.push(params);
          params = null;
          current = '';
          reading = false;
        } else {
          current += char;
          i++;
          continue;
        }
      }
      if (!reading) {
        if (char === '#') {
          reading = true;
          params = [];
          current = '';
          i++;
          continue;
        }
        if (char === '\\' && i + 1 < text.length) i += 2;
        else i++;
        continue;
      }
      if (char === ':') {
        params.push(current);
        current = '';
        i++;
        continue;
      }
      if (char === ';') {
        params.push(current);
        values.push(params);
        params = null;
        current = '';
        reading = false;
        i++;
        continue;
      }
      if (char === '\\') {
        if (unescape) {
          if (i + 1 < text.length) {
            current += text[i + 1];
            i += 2;
          } else i++;
        } else {
          current += char;
          i++;
          if (i < text.length) {
            current += text[i];
            i++;
          }
        }
        continue;
      }
      current += char;
      i++;
    }
    if (reading) {
      params.push(current);
      values.push(params);
    }
    return values.map(entry => entry.map(param => String(param).trim()));
  }

  static parseTimeValue(value) {
    const text = String(value || '').trim();
    if (!text) return 0;
    if (text.includes(':')) {
      let seconds = 0;
      text.split(':').forEach(part => {
        const number = Number(part);
        if (Number.isFinite(number)) seconds = seconds * 60 + number;
      });
      return seconds;
    }
    const number = Number(text);
    return Number.isFinite(number) ? number : 0;
  }

  static parseDWITimestamp(value) {
    const text = String(value || '').trim();
    if (!text) return 0;
    if (text.includes(':')) return SMFile.parseTimeValue(text);
    const number = Number(text);
    if (!Number.isFinite(number)) return 0;
    return text.includes('.') ? number : number / 1000;
  }

  static parseBpmList(value) {
    const result = [];
    String(value || '').split(',').forEach(token => {
      const entry = token.trim();
      if (!entry) return;
      const parts = entry.split('=');
      if (parts.length < 2) return;
      const beat = Number(parts[0].trim());
      const bpm = Number(parts[1].trim());
      if (Number.isFinite(beat) && Number.isFinite(bpm) && beat >= 0 && bpm !== 0) result.push({ beat, bpm });
    });
    return result;
  }

  static parseStopList(value) {
    const result = [];
    String(value || '').split(',').forEach(token => {
      const entry = token.trim();
      if (!entry) return;
      const parts = entry.split('=');
      if (parts.length < 2) return;
      const beat = Number(parts[0].trim());
      const len = Number(parts[1].trim());
      if (Number.isFinite(beat) && Number.isFinite(len) && beat >= 0) result.push({ beat, len });
    });
    return result;
  }

  static createSongData(source, src) {
    const out = {
      bpmChanges: [],
      stops: [],
      offset: 0,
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
    if (src.files) out.files = src.files;
    if (source.baseUrl != null) {
      out.baseUrl = src.baseUrl ? (src.baseUrl.endsWith('/') ? src.baseUrl : src.baseUrl + '/') : '';
      out.fileUrls = {};
    }
    return out;
  }

  static async applySongTag(out, tag, params, src) {
    const value = params[1] !== undefined ? params[1] : '';
    switch (String(tag || '').toUpperCase()) {
      case 'TITLE': out.title = value; break;
      case 'SUBTITLE': out.subtitle = value; break;
      case 'ARTIST': out.artist = value; break;
      case 'TITLETRANSLIT': out.titleTranslit = value; break;
      case 'SUBTITLETRANSLIT': out.subtitleTranslit = value; break;
      case 'ARTISTTRANSLIT': out.artistTranslit = value; break;
      case 'GENRE': out.genre = value; break;
      case 'CREDIT': out.credit = value; break;
      case 'SAMPLESTART': if (value !== '') out.sampleStart = SMFile.parseTimeValue(value); break;
      case 'SAMPLELENGTH': if (value !== '') out.sampleLength = SMFile.parseTimeValue(value); break;
      case 'OFFSET': {
        if (value !== '') {
          const offset = Number(value);
          if (Number.isFinite(offset)) out.offset = offset;
        }
        break;
      }
      case 'BANNER': {
        if (value) {
          out.banner = value;
          const resolved = SMFile.resolveMedia(value, src, out);
          if (resolved) out.bannerUrl = resolved.url;
        }
        break;
      }
      case 'BACKGROUND': {
        if (value) {
          out.background = value;
          const resolved = SMFile.resolveMedia(value, src, out);
          if (resolved) out.backgroundUrl = resolved.url;
        }
        break;
      }
      case 'CDTITLE': {
        if (value) {
          out.cdtitle = value;
          const resolved = SMFile.resolveMedia(value, src, out);
          if (resolved) out.cdtitleUrl = resolved.url;
        }
        break;
      }
      case 'MUSIC':
      case 'FILE': {
        if (value) {
          out.audio = value;
          const resolved = SMFile.resolveMedia(value, src, out);
          if (resolved) out.audioUrl = resolved.url;
        }
        break;
      }
      case 'LYRICSPATH': {
        if (value) {
          out.lyrics = value;
          const resolved = SMFile.resolveMedia(value, src, out, { forLyrics: true });
          if (resolved) {
            out.lyricsContent = resolved.file ? await SMFile.readFileContent(resolved.file) : await SMFile.loadTextFile(resolved.url);
            if (out.fileUrls && resolved.url) out.fileUrls[out.lyrics.toLowerCase()] = resolved.url;
          }
        }
        break;
      }
      case 'BGCHANGES': {
        if (value) {
          value.split(',').forEach(entry => {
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
      case 'BPMS': out.bpmChanges = SMFile.parseBpmList(value); break;
      case 'STOPS': out.stops = SMFile.parseStopList(value); break;
    }
  }

  static finalizeTiming(out) {
    const bpmChanges = [];
    out.bpmChanges
      .slice()
      .sort((a, b) => a.beat - b.beat)
      .forEach(entry => {
        if (bpmChanges.length && bpmChanges[bpmChanges.length - 1].beat === entry.beat) {
          bpmChanges[bpmChanges.length - 1] = entry;
        } else {
          bpmChanges.push(entry);
        }
      });
    const stops = [];
    out.stops
      .slice()
      .sort((a, b) => a.beat - b.beat)
      .forEach(entry => {
        if (stops.length && stops[stops.length - 1].beat === entry.beat) {
          stops[stops.length - 1] = entry;
        } else {
          stops.push(entry);
        }
      });
    out.bpmChanges = bpmChanges;
    out.stops = stops;
    if (out.bpmChanges.length === 0 || out.bpmChanges[0].beat !== 0) throw 'No starting bpm';
    out.bpmChanges[0].sec = 0;
    for (let i = 1; i < out.bpmChanges.length; i++) {
      out.bpmChanges[i].sec = SMFile.beatToSec(out.bpmChanges, out.stops, out.bpmChanges[i].beat);
    }
    for (let i = 0; i < out.stops.length; i++) {
      out.stops[i].sec = SMFile.beatToSec(out.bpmChanges, out.stops, out.stops[i].beat);
    }
  }

  static parseSMNotes(noteData, bpmChanges, stops) {
    const measures = String(noteData || '').split(',');
    const notes = [];
    const holds = [null, null, null, null];
    measures.forEach((measure, measureIndex) => {
      const rows = measure.replace(/\s+/g, '');
      if (!rows.length) return;
      if (rows.length % 4) throw `Invalid length on measure ${measureIndex}, length is ${rows.length}`;
      const rowCount = rows.length / 4;
      for (let rowIndex = 0; rowIndex < rowCount; rowIndex++) {
        const row = rows.slice(rowIndex * 4, rowIndex * 4 + 4);
        const beat = measureIndex * 4 + (rowIndex / rowCount) * 4;
        for (let column = 0; column < 4; column++) {
          const type = row[column];
          if (type === '0') continue;
          if (type === '3') {
            const head = holds[column];
            if (!head) {
              console.warn('hold end without any hold before');
              continue;
            }
            head.beatEnd = beat;
            head.beatLength = beat - head.beat;
            head.secEnd = SMFile.beatToSec(bpmChanges, stops, beat);
            head.secLength = head.secEnd - head.sec;
            holds[column] = null;
            continue;
          }
          if (type === '1' || type === '2' || type === '4' || type === 'M') {
            if ((type === '2' || type === '4') && holds[column]) {
              console.warn('new hold started before last ended');
            }
            const note = {
              type,
              beat,
              sec: SMFile.beatToSec(bpmChanges, stops, beat),
              column
            };
            notes.push(note);
            if (type === '2' || type === '4') holds[column] = note;
            continue;
          }
          console.warn(`invalid note type ${type}, ignored`);
        }
      }
    });
    return notes;
  }

  static parseDWINotes(stepData, bpmChanges, stops) {
    const data = String(stepData || '').replace(/\s+/g, '');
    const noteColumns = {
      '0': [],
      '1': [0, 1],
      '2': [1],
      '3': [1, 3],
      '4': [0],
      '5': [],
      '6': [3],
      '7': [2, 0],
      '8': [2],
      '9': [2, 3],
      'A': [2, 1],
      'B': [0, 3],
      'C': [],
      'D': [],
      'E': [0],
      'F': [1],
      'G': [2],
      'H': [3],
      'I': [0],
      'J': [1],
      'K': [2],
      'L': [3],
      'M': []
    };
    const rows = new Map();
    let beat = 0;
    let increment = 0.5;
    let i = 0;
    const addCharacter = (character, row) => {
      const columns = noteColumns[character];
      if (!columns || !columns.length) return;
      if (!rows.has(row)) rows.set(row, new Map());
      const rowMap = rows.get(row);
      columns.forEach(column => rowMap.set(column, '1'));
    };
    const addHold = (character, row) => {
      const columns = noteColumns[character];
      if (!columns || !columns.length) return;
      if (!rows.has(row)) rows.set(row, new Map());
      const rowMap = rows.get(row);
      columns.forEach(column => rowMap.set(column, '2'));
    };
    const addCharacterWithHold = (character, row) => {
      addCharacter(character, row);
      if (data[i] === '!') {
        i++;
        const holdCharacter = data[i++];
        addHold(holdCharacter, row);
      }
    };
    while (i < data.length) {
      const character = data[i++];
      if (character === '(') { increment = 0.25; continue; }
      if (character === '[') { increment = 1 / 6; continue; }
      if (character === '{') { increment = 1 / 16; continue; }
      if (character === '`') { increment = 1 / 48; continue; }
      if (character === ')' || character === ']' || character === '}' || character === '\'' || character === '>') {
        increment = 0.5;
        continue;
      }
      if (character === '!') continue;
      if (character === '<') {
        let k = i;
        let is192 = false;
        while (k < data.length) {
          if (data[k] === '>') break;
          if (data[k] === '0') {
            is192 = true;
            break;
          }
          k++;
        }
        if (is192) {
          increment = 1 / 48;
          continue;
        }
        const row = Math.round(beat * 48);
        while (i < data.length) {
          const jumpCharacter = data[i++];
          if (jumpCharacter === '>') break;
          addCharacterWithHold(jumpCharacter, row);
        }
        beat += increment;
        continue;
      }
      addCharacterWithHold(character, Math.round(beat * 48));
      beat += increment;
    }
    const sortedRows = Array.from(rows.keys()).sort((a, b) => a - b);
    const holdEnds = new Map();
    for (let rowIndex = 0; rowIndex < sortedRows.length; rowIndex++) {
      const row = sortedRows[rowIndex];
      const rowMap = rows.get(row);
      if (!rowMap) continue;
      for (const column of Array.from(rowMap.keys()).sort((a, b) => a - b)) {
        if (rowMap.get(column) !== '2') continue;
        let tailRow = null;
        for (let nextIndex = rowIndex + 1; nextIndex < sortedRows.length; nextIndex++) {
          const candidateRow = sortedRows[nextIndex];
          const candidateMap = rows.get(candidateRow);
          if (candidateMap && candidateMap.has(column)) {
            tailRow = candidateRow;
            break;
          }
        }
        if (tailRow === null) {
          rowMap.delete(column);
        } else {
          rows.get(tailRow).delete(column);
          holdEnds.set(`${row}:${column}`, tailRow);
        }
      }
    }
    const notes = [];
    sortedRows.forEach(row => {
      const rowMap = rows.get(row);
      if (!rowMap || !rowMap.size) return;
      const noteBeat = row / 48;
      Array.from(rowMap.keys()).sort((a, b) => a - b).forEach(column => {
        const type = rowMap.get(column);
        if (type !== '1' && type !== '2') return;
        const note = {
          type,
          beat: noteBeat,
          sec: SMFile.beatToSec(bpmChanges, stops, noteBeat),
          column
        };
        if (type === '2') {
          const endRow = holdEnds.get(`${row}:${column}`);
          if (endRow === undefined) return;
          note.beatEnd = endRow / 48;
          note.beatLength = note.beatEnd - note.beat;
          note.secEnd = SMFile.beatToSec(bpmChanges, stops, note.beatEnd);
          note.secLength = note.secEnd - note.sec;
        }
        notes.push(note);
      });
    });
    return notes;
  }

  static async parseSMOrSSCEntries(entries, source, src, format) {
    const out = SMFile.createSongData(source, src);
    const charts = [];
    const addChart = (type, rating, author, noteData) => {
      const normalizedRating = String(rating == null ? '' : rating).trim() || '1';
      charts.push({
        type: SMFile.normalizeDifficultyName(type),
        rating: normalizedRating,
        author: author || '',
        noteData: noteData || ''
      });
    };
    const addLegacyChart = params => {
      const mode = String(params[1] || '').trim().toLowerCase();
      if (!SMFile.isSupportedGameMode(mode)) return;
      addChart(params[3], params[4], params[2], params[6]);
    };
    if (format === 'ssc') {
      let chart = null;
      for (const params of entries) {
        const tag = String(params[0] || '').toUpperCase();
        if (tag === 'NOTEDATA') {
          chart = { type: '', difficulty: '', rating: '', description: '', chartName: '', credit: '' };
          continue;
        }
        if (chart) {
          switch (tag) {
            case 'STEPSTYPE': chart.type = String(params[1] || '').trim().toLowerCase(); break;
            case 'DIFFICULTY': chart.difficulty = params[1]; break;
            case 'METER': chart.rating = params[1]; break;
            case 'DESCRIPTION': chart.description = params[1] || ''; break;
            case 'CHARTNAME': chart.chartName = params[1] || ''; break;
            case 'CREDIT': chart.credit = params[1] || ''; break;
            case 'NOTES':
            case 'NOTES2':
              if (SMFile.isSupportedGameMode(chart.type)) {
                addChart(chart.difficulty, chart.rating, chart.description || chart.chartName || chart.credit, params[1]);
              }
              chart = null;
              break;
          }
          continue;
        }
        if ((tag === 'NOTES' || tag === 'NOTES2') && params.length >= 7) {
          addLegacyChart(params);
          continue;
        }
        await SMFile.applySongTag(out, tag, params, src);
      }
    } else {
      for (const params of entries) {
        const tag = String(params[0] || '').toUpperCase();
        if ((tag === 'NOTES' || tag === 'NOTES2') && params.length >= 7) {
          addLegacyChart(params);
          continue;
        }
        await SMFile.applySongTag(out, tag, params, src);
      }
    }
    SMFile.finalizeTiming(out);
    for (const chart of charts) {
      const key = chart.type + chart.rating;
      out.notes[key] = SMFile.parseSMNotes(chart.noteData, out.bpmChanges, out.stops);
      out.difficulties.push({ author: chart.author, type: chart.type, rating: chart.rating });
    }
    return out;
  }

  static async parseDWIEntries(entries, source, src) {
    const out = SMFile.createSongData(source, src);
    const charts = [];
    const setBpm = (beat, bpm) => {
      const existing = out.bpmChanges.findIndex(entry => Math.abs(entry.beat - beat) < 1e-9);
      if (existing !== -1) out.bpmChanges[existing] = { beat, bpm };
      else out.bpmChanges.push({ beat, bpm });
    };
    for (const params of entries) {
      const tag = String(params[0] || '').toUpperCase();
      const value = params[1] !== undefined ? params[1] : '';
      switch (tag) {
        case 'GAP': {
          const gap = Number(value);
          if (Number.isFinite(gap)) out.offset = -gap / 1000;
          break;
        }
        case 'BPM': {
          const bpm = Number(value);
          if (Number.isFinite(bpm) && bpm !== 0) setBpm(0, bpm);
          break;
        }
        case 'CHANGEBPM':
        case 'BPMCHANGE': {
          String(value).split(',').forEach(entry => {
            const parts = entry.trim().split('=');
            if (parts.length < 2) return;
            const beat = Number(parts[0].trim()) / 4;
            const bpm = Number(parts[1].trim());
            if (Number.isFinite(beat) && Number.isFinite(bpm) && beat >= 0 && bpm !== 0) setBpm(beat, bpm);
          });
          break;
        }
        case 'FREEZE': {
          String(value).split(',').forEach(entry => {
            const parts = entry.trim().split('=');
            if (parts.length < 2) return;
            const beat = Number(parts[0].trim()) / 4;
            const len = Number(parts[1].trim()) / 1000;
            if (Number.isFinite(beat) && Number.isFinite(len) && beat >= 0 && len > 0) out.stops.push({ beat, len });
          });
          break;
        }
        case 'SAMPLESTART': out.sampleStart = SMFile.parseDWITimestamp(value); break;
        case 'SAMPLELENGTH': {
          let len = SMFile.parseDWITimestamp(value);
          if (len > 0 && len < 1) len *= 1000;
          out.sampleLength = len;
          break;
        }
        case 'SINGLE': {
          if (SMFile.isSupportedGameMode('dance-single')) {
            charts.push({
              difficulty: SMFile.normalizeDifficultyName(value),
              rating: String(params[2] == null ? '' : params[2]).trim() || '1',
              noteData: params[3] || ''
            });
          }
          break;
        }
        case 'DOUBLE':
        case 'COUPLE':
        case 'SOLO':
          break;
        default:
          await SMFile.applySongTag(out, tag === 'FILE' ? 'MUSIC' : tag, params, src);
      }
    }
    SMFile.finalizeTiming(out);
    for (const chart of charts) {
      const key = chart.difficulty + chart.rating;
      out.notes[key] = SMFile.parseDWINotes(chart.noteData, out.bpmChanges, out.stops);
      out.difficulties.push({ author: '', type: chart.difficulty, rating: chart.rating });
    }
    return out;
  }

  static getCompanionChartCandidates(fileNames, baseName, extensions) {
    const names = Array.from(new Set((fileNames || []).map(name =>
      String(name).split(/[/\\]/).pop().toLowerCase()
    )));
    const candidates = [];
    if (baseName) {
      const lowerBase = baseName.toLowerCase();
      for (const extension of extensions) {
        const candidate = `${lowerBase}.${extension}`;
        if (names.includes(candidate) && !candidates.includes(candidate)) candidates.push(candidate);
      }
    }
    const others = SMFile.sortChartFileNames(names.filter(name =>
      extensions.includes(SMFile.getChartFileExtension(name)) && !candidates.includes(name)
    ));
    return candidates.concat(others);
  }

  static mergeMissingMedia(out, sibling) {
    if (!out.audio && sibling.audio) out.audio = sibling.audio;
    if (!out.audioUrl && sibling.audioUrl) {
      out.audio = sibling.audio || out.audio;
      out.audioUrl = sibling.audioUrl;
    }
    if (!out.banner && sibling.banner) out.banner = sibling.banner;
    if (!out.bannerUrl && sibling.bannerUrl) {
      out.banner = sibling.banner || out.banner;
      out.bannerUrl = sibling.bannerUrl;
    }
    if (!out.background && sibling.background) out.background = sibling.background;
    if (!out.backgroundUrl && sibling.backgroundUrl) {
      out.background = sibling.background || out.background;
      out.backgroundUrl = sibling.backgroundUrl;
    }
    if ((!out.backgrounds || out.backgrounds.length === 0) && Array.isArray(sibling.backgrounds) && sibling.backgrounds.length) {
      out.backgrounds = sibling.backgrounds.map(entry => ({ ...entry }));
    }
    if (!out.cdtitle && sibling.cdtitle) out.cdtitle = sibling.cdtitle;
    if (!out.cdtitleUrl && sibling.cdtitleUrl) {
      out.cdtitle = sibling.cdtitle || out.cdtitle;
      out.cdtitleUrl = sibling.cdtitleUrl;
    }
    if (!out.lyrics && sibling.lyrics) out.lyrics = sibling.lyrics;
    if (!out.lyricsContent && sibling.lyricsContent) out.lyricsContent = sibling.lyricsContent;
  }

  static async applyDWICompanionMedia(out, source, src) {
    const extensions = SMFile.getSupportedChartExtensions().filter(extension => extension !== 'dwi');
    const chartFileName = String(src.chartFileName || '').split(/[/\\]/).pop();
    const extension = SMFile.getChartFileExtension(chartFileName);
    const baseName = extension ? chartFileName.slice(0, -(extension.length + 1)) : chartFileName;
    let candidates = [];
    if (src.files) {
      candidates = SMFile.getCompanionChartCandidates(Object.keys(src.files), baseName, extensions);
    } else if (Array.isArray(src.fileNames)) {
      candidates = SMFile.getCompanionChartCandidates(src.fileNames, baseName, extensions);
    } else if (src.baseUrl != null && baseName) {
      candidates = extensions.map(extension => `${baseName}.${extension}`);
    }
    for (const candidate of candidates) {
      let content = null;
      if (src.files) {
        const file = src.files[candidate.toLowerCase()];
        if (file) content = await SMFile.readFileContent(file);
      } else if (src.loadText) {
        content = await src.loadText(candidate);
      } else if (src.baseUrl != null) {
        const baseUrl = src.baseUrl ? (src.baseUrl.endsWith('/') ? src.baseUrl : src.baseUrl + '/') : '';
        content = await SMFile.loadTextFile(SMFile.resolveFileUrl(candidate, baseUrl));
      }
      if (!content) continue;
      try {
        const sibling = await SMFile.parse(content, {
          ...source,
          chartFileName: candidate,
          skipMediaFallback: true,
          loadText: src.loadText,
          fileNames: src.fileNames
        }, SMFile.getChartFileExtension(candidate));
        SMFile.mergeMissingMedia(out, sibling);
      } catch (error) {}
    }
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
