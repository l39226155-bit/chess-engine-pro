export const DEFAULT_SETTINGS = Object.freeze({
  engineProfile: 'stockfish-19-lite',
  limitStrength: false,
  moveTimeSeconds: 1.5,
  searchDepth: 0,
  hashMB: 64,
  skillLevel: -1,
  topMoves: 3,
  engineElo: 2400,
  clockBasedMoveTime: false,
  clockTimeSeconds: 180,
  clockIncrementSeconds: 2,
  inaccuracyThreshold: 50,
  mistakeThreshold: 100,
  blunderThreshold: 250,
  randomMoveDelayMs: 600,
  autoNewGame: false,
  autoResignOnMate: false,
  sidebarVisible: true,
  boardFlipped: false,
  showArrows: true,
  trainingOpponent: false,
  trainingColor: 'white'
});

export const ENGINE_PROFILE_IDS = ['stockfish-19-lite', 'stockfish-19-full'];

function clampNumber(value, min, max, fallback) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(max, Math.max(min, number));
}

function toBool(value, fallback) {
  if (typeof value === 'boolean') return value;
  if (value === 'true' || value === '1' || value === 1) return true;
  if (value === 'false' || value === '0' || value === 0) return false;
  return fallback;
}

export function normalizeSettings(raw) {
  const input = raw && typeof raw === 'object' ? raw : {};
  const merged = { ...DEFAULT_SETTINGS, ...input };

  const inaccuracy = Math.round(clampNumber(merged.inaccuracyThreshold, 10, 500, DEFAULT_SETTINGS.inaccuracyThreshold));
  const mistake = Math.max(inaccuracy + 10, Math.round(clampNumber(merged.mistakeThreshold, 20, 800, DEFAULT_SETTINGS.mistakeThreshold)));
  const blunder = Math.max(mistake + 10, Math.round(clampNumber(merged.blunderThreshold, 30, 1500, DEFAULT_SETTINGS.blunderThreshold)));

  const engineProfile = ENGINE_PROFILE_IDS.includes(merged.engineProfile)
    ? merged.engineProfile
    : DEFAULT_SETTINGS.engineProfile;

  const trainingColor = merged.trainingColor === 'black' ? 'black' : 'white';

  return {
    engineProfile,
    limitStrength: toBool(merged.limitStrength, DEFAULT_SETTINGS.limitStrength),
    moveTimeSeconds: Math.round(clampNumber(merged.moveTimeSeconds, 0.1, 120, DEFAULT_SETTINGS.moveTimeSeconds) * 10) / 10,
    searchDepth: Math.round(clampNumber(merged.searchDepth, 0, 99, DEFAULT_SETTINGS.searchDepth)),
    hashMB: Math.round(clampNumber(merged.hashMB, 16, 2048, DEFAULT_SETTINGS.hashMB)),
    skillLevel: Math.round(clampNumber(merged.skillLevel, -1, 20, DEFAULT_SETTINGS.skillLevel)),
    topMoves: Math.round(clampNumber(merged.topMoves, 1, 5, DEFAULT_SETTINGS.topMoves)),
    engineElo: Math.round(clampNumber(merged.engineElo, 1320, 3190, DEFAULT_SETTINGS.engineElo)),
    clockBasedMoveTime: toBool(merged.clockBasedMoveTime, DEFAULT_SETTINGS.clockBasedMoveTime),
    clockTimeSeconds: Math.round(clampNumber(merged.clockTimeSeconds, 5, 7200, DEFAULT_SETTINGS.clockTimeSeconds)),
    clockIncrementSeconds: Math.round(clampNumber(merged.clockIncrementSeconds, 0, 180, DEFAULT_SETTINGS.clockIncrementSeconds)),
    inaccuracyThreshold: inaccuracy,
    mistakeThreshold: mistake,
    blunderThreshold: blunder,
    randomMoveDelayMs: Math.round(clampNumber(merged.randomMoveDelayMs, 0, 10000, DEFAULT_SETTINGS.randomMoveDelayMs)),
    autoNewGame: toBool(merged.autoNewGame, DEFAULT_SETTINGS.autoNewGame),
    autoResignOnMate: toBool(merged.autoResignOnMate, DEFAULT_SETTINGS.autoResignOnMate),
    sidebarVisible: toBool(merged.sidebarVisible, DEFAULT_SETTINGS.sidebarVisible),
    boardFlipped: toBool(merged.boardFlipped, DEFAULT_SETTINGS.boardFlipped),
    showArrows: toBool(merged.showArrows, DEFAULT_SETTINGS.showArrows),
    trainingOpponent: toBool(merged.trainingOpponent, DEFAULT_SETTINGS.trainingOpponent),
    trainingColor
  };
}

export function effectiveMoveTimeSeconds(settings) {
  const base = clampNumber(settings.moveTimeSeconds, 0.1, 120, DEFAULT_SETTINGS.moveTimeSeconds);
  if (!settings.clockBasedMoveTime) return base;
  const remaining = clampNumber(settings.clockTimeSeconds, 5, 7200, DEFAULT_SETTINGS.clockTimeSeconds);
  const increment = clampNumber(settings.clockIncrementSeconds, 0, 180, DEFAULT_SETTINGS.clockIncrementSeconds);
  const clockBudget = remaining / 30 + increment * 0.6;
  return Math.round(Math.min(base, Math.max(0.1, clockBudget)) * 10) / 10;
}

export function qualityThresholds(settings) {
  return {
    inaccuracy: settings.inaccuracyThreshold,
    mistake: settings.mistakeThreshold,
    blunder: settings.blunderThreshold
  };
}
