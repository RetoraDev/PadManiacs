/** @type {Object} Default settings and user data including characters and achievements */
const DEFAULT_ACCOUNT = {
  version: 1.3, // 1.3.0
  firstRun: true,
  settings: {
    volume: 100,
    sfxVolume: 100,
    audioEngine: "audiotag",
    autoplay: false,
    language: 0,
    enableMenuMusic: true,
    randomSong: false,
    renderer: 0,
    enableMouse: true,
    enableTouch: true,
    pixelated: true,
    noteColorOption: "NOTE",
    noteSpeedMult: 1,
    userOffset: 0,
    scrollDirection: "falling",
    visualizer: "BPM",
    metronome: "OFF",
    beatLines: false,
    beatsPerMeasure: 4, // NOTE: Hardcoded, not configurable
    speedMod: "X-MOD",
    hapticFeedback: false,
    backgroundOpacity: 0.7,
    buttonStyle: 'xbox',
    enableChartBackground: true,
    backgroundOpacity: 0.3,
    videoBackgroundOpacity: 0.9,
    videoFps: 2, // 30 FPS
    enableSongInfo: true,
    chartFormatPriority: window.SUPPORTED_CHART_EXTENSIONS.slice(),
    enableTemperature: false,
    touch: {
      controlsScalePortrait: 1.0,
      controlsScaleLandscape: 1.0,
      controlsOpacityPortrait: 0.4,
      controlsOpacityLandscape: 0.4,
      rhythmPadScalePortrait: 1.0,
      rhythmPadScaleLandscape: 1.0,
      portraitScreenPosition: 45,
      showRhythmPadInLandscape: true
    },
    chartModifiers: {
      'NO JUMPS': false,
      'NO HANDS': false,
      'NO FREEZES': false,
      'NO MINES': false,
      'MIRRORED': false,
      'RANDOMIZED': false 
    },
    // AVI bgvideo decoding (FFmpeg.wasm)
    aviSettings: {
      ffmpegPreset: 'ultrafast',
      crf: 32,
      scaleToGameRes: false,
      deleteOriginal: false
    },
    // Addon system settings
    safeMode: false,
    enabledAddons: [],
    hibernatingAddons: []
  },
  characters: {
    unlockedHairs: {
      front: [1],
      back: [1]
    },
    unlockedItems: ["top_seifuku_default", "bottom_skirt_blue", "shoes_common"],
    currentCharacter: DEFAULT_CHARACTER.name,
    list: [JSON.parse(JSON.stringify(DEFAULT_CHARACTER))]
  },
  lastSong: null,
  songSelectStartingIndex: {
    local: 0,
    external: 0
  },
  highScores: {},
  stats: {
    // Gameplay stats
    totalGamesPlayed: 0,
    totalBeginnerGamesPlayed: 0,
    totalEasyGamesPlayed: 0,
    totalMediumGamesPlayed: 0,
    totalHardGamesPlayed: 0,
    totalChallengeGamesPlayed: 0,
    totalEditGamesPlayed: 0,
    totalTimePlayed: 0, // in seconds
    totalScore: 0,
    maxCombo: 0,
    perfectGames: 0,
    maxMarvelousInGame: 0,
    fullCombos: 0,
    flawlessFullCombos: 0,
    absoluteFlawless: 0,
    maxFullComboStreak: 0,
    currentFullComboStreak: 0,
    flawlessStreak: 0,
    multiplayerGamesPlayed: 0,

    // Character stats
    charactersCreated: 0,
    maxCharacterLevel: 1,
    skillsUnlocked: 0,

    // Progression stats
    currentStreak: 0,
    longestStreak: 0,
    lastPlayedDate: null,

    // Mastery stats
    difficultiesCompleted: 0,
    highScoresSet: 0,

    // Time-based stats
    totalPlaySessions: 0,
    averageSessionTime: 0,
    longestSession: 0, // in seconds
    currentSessionStart: null,

    // Time achievement flags
    playedAtNight: false,
    playedEarlyMorning: false,
    playedWeekend: false,
    playedHoliday: false,

    // Detailed tracking
    totalNotesHit: 0,
    totalMarvelous: 0,
    totalPerfect: 0,
    totalGreat: 0,
    totalGood: 0,
    totalBoo: 0,
    totalMiss: 0,

    // Editor stats
    totalPlacedArrows: 0,
    totalPlacedFreezes: 0,
    totalPlacedMines: 0,
    totalImportedSongs: 0,
    totalExportedSongs: 0,

    // Miscellaneous
    maxSkillsInGame: 0,
    gameRated: false,
    ratingPromptSnoozeUntil: 0,
    featureRequestPrompted: false,
    lastCrashed: false,
    lastCrashPromptedAt: 0,
    submittedBugReport: false,
    wentToCommunity: false,
    communityPromptSnoozeUntil: 0,
    editorTimeSpent: 0, 
    chartsCreated: 0,
    chartsWithDifficultySet: 0,
    usedAllNoteTypesInChart: false,
    chartsTestPlayed: 0
  },
  achievements: {
    unlocked: {},
    progress: {}
  },
  mapping: {
    keyboard: DEFAULT_KEYBOARD_MAPPING,
    gamepad: DEFAULT_GAMEPAD_MAPPING
  }
};
