import { Chess } from '../vendor/chess.js';
import {
  normalizeSettings,
  effectiveMoveTimeSeconds,
  qualityThresholds
} from './settings.js';
import {
  classifyChessComUrl,
  modePolicy,
  PROBE_SOURCE,
  buildDetectedPosition,
  PAGE_MODES
} from './chesscom.js';
import {
  formatScore,
  scoreToWinProbability,
  whiteScoreToCentipawns,
  pvToSan,
  uciToSan
} from './uciParser.js';
import {
  classifyLoss,
  explainMove,
  moveLossForMover,
  QUALITY_LABELS
} from './moveQuality.js';
import { ChessBoardView, findKingSquare } from './boardView.js';
import { UciClient } from './uciClient.js';
import { loadOpenings, findOpening } from './openings.js';

const api = window.chessmaster;
const $ = (id) => document.getElementById(id);

const appInfo = await api.appInfo();
const openings = await loadOpenings();
let settings = normalizeSettings(await api.getSettings());
let profiles = Array.isArray(appInfo.profiles) ? appInfo.profiles : [];

const state = {
  chess: new Chess(),
  sourceMode: 'local',
  hasDetected: false,
  manualOverride: false,
  detected: null,
  detectedKey: '',
  pageGameOver: false,
  detectionError: null,
  chesscomMode: 'home',
  currentUrl: 'https://www.chess.com/',
  selectedSquare: null,
  legalTargets: [],
  pendingPromotion: null,
  lastMove: null,
  hintArrow: null,
  opponentArrow: null,
  activeLineRank: 1,
  analysis: {
    lines: [],
    bestMove: null,
    thinking: false,
    depth: 0,
    nps: 0,
    timeMs: 0,
    hashfull: 0
  },
  moveComparisons: [],
  pendingComparison: null,
  policy: modePolicy('home', false),
  engineStatus: { state: 'starting' },
  training: {
    started: false,
    opponentColor: null,
    replyToken: 0,
    replyTimer: null,
    replyForFen: null,
    autoNewTimer: null,
    status: 'Lokale Trainingsstellung – Engine-Hinweise verfügbar.',
    hintText: 'Noch kein Hinweis.'
  },
  review: {
    active: false,
    progress: 0,
    results: null
  },
  openingExplorer: {
    openingId: '',
    ply: 0,
    text: 'Wähle eine Eröffnung.'
  },
  smokeTest: Boolean(appInfo.smokeTest),
  renderScheduled: false,
  probePending: false,
  saveTimer: null,
  toastTimer: null
};

let boardView = null;
let engine = null;

const settingControls = [
  ['limitStrength', 'set-limit-strength', 'checkbox'],
  ['moveTimeSeconds', 'set-move-time', 'number'],
  ['searchDepth', 'set-search-depth', 'number'],
  ['hashMB', 'set-hash', 'number'],
  ['skillLevel', 'set-skill', 'number'],
  ['topMoves', 'set-top-moves', 'number'],
  ['engineElo', 'set-elo', 'number'],
  ['clockBasedMoveTime', 'set-clock-based', 'checkbox'],
  ['clockTimeSeconds', 'set-clock-time', 'number'],
  ['clockIncrementSeconds', 'set-clock-inc', 'number'],
  ['inaccuracyThreshold', 'set-inaccuracy', 'number'],
  ['mistakeThreshold', 'set-mistake', 'number'],
  ['blunderThreshold', 'set-blunder', 'number'],
  ['randomMoveDelayMs', 'set-random-delay', 'number'],
  ['autoNewGame', 'set-auto-new', 'checkbox'],
  ['autoResignOnMate', 'set-auto-resign', 'checkbox'],
  ['showArrows', 'set-show-arrows', 'checkbox'],
  ['trainingOpponent', 'training-opponent', 'checkbox'],
  ['trainingColor', 'training-color', 'select']
];

const elements = {
  webview: $('chesscom'),
  sidebar: $('sidebar'),
  loading: $('webview-loading'),
  error: $('webview-error'),
  errorText: $('webview-error-text'),
  fairplayBanner: $('fairplay-banner'),
  fairplayText: $('fairplay-text'),
  modeBadge: $('page-mode-badge'),
  urlText: $('page-url'),
  engineStatus: $('engine-status'),
  boardContainer: $('board-container'),
  evalFill: $('eval-fill'),
  evalChip: $('eval-chip'),
  bestMoveSan: $('best-move-san'),
  bestMovePv: $('best-move-pv'),
  analysisProgress: $('analysis-progress'),
  metricDepth: $('metric-depth'),
  metricNps: $('metric-nps'),
  metricHash: $('metric-hash'),
  metricTime: $('metric-time'),
  multipvLabel: $('multipv-label'),
  topMoves: $('top-moves'),
  movesCount: $('moves-count'),
  playedMoves: $('played-moves'),
  lastMoveQuality: $('last-move-quality'),
  positionStatus: $('position-status'),
  fenInput: $('fen-input'),
  openingInfo: $('opening-info'),
  trainingLock: $('training-lock'),
  trainingStatus: $('training-status'),
  trainingHintText: $('training-hint-text'),
  trainingMoveCount: $('training-move-count'),
  trainingErrors: $('training-errors'),
  trainingColor: $('training-color'),
  trainingOpponent: $('training-opponent'),
  engineInfo: $('engine-info'),
  engineSelect: $('set-engine'),
  clockEffective: $('clock-effective'),
  setSkill: $('set-skill'),
  setElo: $('set-elo'),
  downloadWrap: $('download-progress-wrap'),
  downloadFill: $('download-progress-fill'),
  downloadText: $('download-progress'),
  pgnFile: $('pgn-file'),
  pgnText: $('pgn-text'),
  reviewProgress: $('review-progress'),
  reviewFill: $('review-progress-fill'),
  reviewSummary: $('review-summary'),
  openingSelect: $('opening-select'),
  openingExplorerStatus: $('opening-explorer-status'),
  promotionModal: $('promotion-modal'),
  toast: $('toast')
};

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatInteger(value) {
  const number = Number(value) || 0;
  try {
    return new Intl.NumberFormat('de-DE').format(number);
  } catch {
    return String(number);
  }
}

function showToast(message) {
  if (!elements.toast) return;
  elements.toast.textContent = message;
  elements.toast.hidden = false;
  if (state.toastTimer) clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(() => {
    elements.toast.hidden = true;
  }, 2600);
}

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitFor(check, timeoutMs, intervalMs = 50) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (check()) return true;
    await wait(intervalMs);
  }
  return false;
}

// ---------------------------------------------------------------- engine

engine = new UciClient(api, {
  onStatus: handleEngineStatus,
  onUpdate: (snapshot) => handleAnalysisSnapshot(snapshot, false),
  onBestMove: (snapshot) => handleAnalysisSnapshot(snapshot, true)
});

function handleEngineStatus(status) {
  state.engineStatus = status || { state: 'error', message: 'Unbekannter Fehler' };
  if (status && status.state === 'ready') {
    state.engineStatus = { ...status, state: 'ready' };
    if (shouldAnalyze()) requestAnalysis();
  } else if (status && status.state === 'error') {
    showToast(`Engine-Fehler: ${status.message || 'unbekannt'}`);
    if (state.smokeTest) {
      api.smokeResult({ ok: false, error: status.message || 'Engine error' });
    }
  }
  scheduleRender();
}

function shouldAnalyze() {
  if (!state.policy.allowed || state.review.active) return false;
  if (state.sourceMode === 'local') return true;
  return state.sourceMode === 'chesscom' && state.hasDetected;
}

function resetAnalysisState() {
  state.analysis = {
    lines: [],
    bestMove: null,
    thinking: true,
    depth: 0,
    nps: 0,
    timeMs: 0,
    hashfull: 0
  };
  state.activeLineRank = 1;
  state.hintArrow = null;
  state.opponentArrow = null;
}

function clearAnalysisState() {
  state.analysis = {
    lines: [],
    bestMove: null,
    thinking: false,
    depth: 0,
    nps: 0,
    timeMs: 0,
    hashfull: 0
  };
  state.activeLineRank = 1;
  state.hintArrow = null;
  state.opponentArrow = null;
}

function requestAnalysis() {
  if (!shouldAnalyze()) {
    engine.stop();
    clearAnalysisState();
    scheduleRender();
    return;
  }
  if (state.chess.isGameOver()) {
    clearAnalysisState();
    scheduleRender();
    return;
  }
  if (!engine.engineReady) {
    state.analysis.thinking = true;
    scheduleRender();
    return;
  }
  const fen = state.chess.fen();
  const turn = state.chess.turn();
  state.analysis.thinking = true;
  engine.analyze(fen, settings, turn, {
    onUpdate: (snapshot) => handleAnalysisSnapshot(snapshot, false),
    onBestMove: (snapshot) => handleAnalysisSnapshot(snapshot, true)
  });
  scheduleRender();
}

function handleAnalysisSnapshot(snapshot, final) {
  if (!snapshot || state.review.active) return;
  if (snapshot.fen !== state.chess.fen()) return;
  state.analysis.lines = Array.isArray(snapshot.lines) ? snapshot.lines : [];
  state.analysis.bestMove = snapshot.bestMove || state.analysis.bestMove;
  state.analysis.thinking = !final && Boolean(snapshot.thinking);
  if (snapshot.depth) state.analysis.depth = snapshot.depth;
  if (snapshot.nps) state.analysis.nps = snapshot.nps;
  if (snapshot.timeMs) state.analysis.timeMs = snapshot.timeMs;
  if (snapshot.hashfull) state.analysis.hashfull = snapshot.hashfull;
  if (final) finalizeComparison(snapshot);
  scheduleRender();
}

function finalizeComparison(snapshot) {
  const comparison = state.pendingComparison;
  if (!comparison) return;
  if (snapshot.fen !== state.chess.fen()) return;
  const line = (snapshot.lines || []).find((item) => item.rank === 1) || (snapshot.lines || [])[0];
  const afterScore = line ? line.score : null;
  comparison.afterScore = afterScore;
  if (comparison.beforeScore && afterScore) {
    comparison.loss = moveLossForMover({
      beforeWhiteScore: comparison.beforeScore,
      afterWhiteScore: afterScore,
      moverColor: comparison.color,
      whiteScoreToCentipawns
    });
    comparison.quality = comparison.playedIsBest
      ? 'best'
      : classifyLoss(comparison.loss, qualityThresholds(settings));
    comparison.explanation = explainMove({
      san: comparison.san,
      bestSan: comparison.bestSan,
      loss: comparison.loss,
      quality: comparison.quality,
      playedIsEngineBest: comparison.playedIsBest
    });
  } else if (comparison.playedIsBest) {
    comparison.loss = 0;
    comparison.quality = 'best';
    comparison.explanation = `${comparison.san} entspricht dem Engine-Vorschlag.`;
  } else {
    comparison.loss = null;
    comparison.quality = 'good';
    comparison.explanation = `${comparison.san} gespielt. Keine Vergleichsbewertung verfügbar.`;
  }
  comparison.pending = false;
  state.pendingComparison = null;
  scheduleEngineReply(snapshot);
}

function invalidateEngineReply() {
  state.training.replyToken += 1;
  state.training.replyForFen = null;
  if (state.training.replyTimer) {
    clearTimeout(state.training.replyTimer);
    state.training.replyTimer = null;
  }
}

function shouldEngineReply() {
  return state.sourceMode === 'local' &&
    state.manualOverride &&
    state.training.started &&
    settings.trainingOpponent &&
    Boolean(state.training.opponentColor) &&
    state.chess.turn() === state.training.opponentColor &&
    !state.chess.isGameOver() &&
    state.policy.allowed &&
    !state.review.active;
}

function scheduleEngineReply(snapshot) {
  if (!shouldEngineReply()) return;
  const uci = snapshot.bestMove ||
    (snapshot.lines || []).find((line) => line.rank === 1)?.pv?.[0] ||
    (snapshot.lines || [])[0]?.pv?.[0];
  if (!uci) return;
  const fen = state.chess.fen();
  if (state.training.replyForFen === fen && state.training.replyTimer) return;

  invalidateEngineReply();
  const token = state.training.replyToken;
  state.training.replyForFen = fen;
  const baseDelay = Math.max(0, settings.randomMoveDelayMs);
  const delay = baseDelay === 0 ? 0 : baseDelay + Math.floor(Math.random() * (baseDelay * 0.4 + 1));
  state.training.replyTimer = setTimeout(() => {
    state.training.replyTimer = null;
    state.training.replyForFen = null;
    if (token !== state.training.replyToken) return;
    if (state.chess.fen() !== fen || !shouldEngineReply()) return;
    const move = applyUciMove(uci, { byEngine: true });
    if (move) {
      state.training.status = `Engine spielt ${move.san}.`;
      handlePositionChanged({ analyze: true });
    }
  }, delay);
}

function applyUciMove(uci, { byEngine = false } = {}) {
  if (!uci || uci.length < 4) return null;
  const from = uci.slice(0, 2);
  const to = uci.slice(2, 4);
  const promotion = uci.length > 4 ? uci[4].toLowerCase() : undefined;
  const legal = state.chess.moves({ square: from, verbose: true })
    .find((move) => move.to === to && (promotion ? move.promotion === promotion : !move.promotion));
  if (!legal) return null;
  const moverColor = state.chess.turn();
  const move = state.chess.move({ from, to, promotion: legal.promotion });
  if (!move) return null;
  state.lastMove = { from: move.from, to: move.to };
  state.selectedSquare = null;
  state.legalTargets = [];
  hidePromotion();
  state.hintArrow = null;
  state.opponentArrow = null;
  if (byEngine) {
    state.moveComparisons.push({
      ply: state.moveComparisons.length + 1,
      color: moverColor,
      san: move.san,
      uci: move.lan,
      byEngine: true,
      pending: false,
      quality: null,
      loss: null,
      explanation: `Engine spielt ${move.san}.`
    });
    state.pendingComparison = null;
  }
  return move;
}

// ---------------------------------------------------------------- policy & position

function applyPolicyState() {
  const gameOver = state.pageGameOver ||
    (state.sourceMode === 'chesscom' && state.hasDetected && state.chess.isGameOver());
  const policy = modePolicy(state.chesscomMode, gameOver);
  const wasAllowed = state.policy.allowed;
  state.policy = policy;
  if (!policy.allowed) {
    invalidateEngineReply();
    if (state.training.autoNewTimer) {
      clearTimeout(state.training.autoNewTimer);
      state.training.autoNewTimer = null;
    }
    engine.stop();
    clearAnalysisState();
    state.selectedSquare = null;
    state.legalTargets = [];
    hidePromotion();
  }
  return wasAllowed;
}

function handlePositionChanged({ analyze = true } = {}) {
  invalidateEngineReply();
  state.hintArrow = null;
  state.opponentArrow = null;
  state.training.hintText = 'Noch kein Hinweis.';
  state.selectedSquare = null;
  state.legalTargets = [];
  hidePromotion();
  applyPolicyState();

  if (state.chess.isGameOver()) {
    clearAnalysisState();
    engine.stop();
    if (state.pendingComparison) {
      const comparison = state.pendingComparison;
      comparison.pending = false;
      comparison.loss = null;
      comparison.quality = comparison.playedIsBest ? 'best' : 'good';
      comparison.explanation = state.chess.isCheckmate()
        ? `${comparison.san} setzt matt!`
        : `${comparison.san} beendet die Partie.`;
      state.pendingComparison = null;
    }
    handleLocalGameOver();
    scheduleRender();
    return;
  }

  if (analyze && shouldAnalyze()) {
    resetAnalysisState();
    requestAnalysis();
  } else {
    engine.stop();
    clearAnalysisState();
  }
  scheduleRender();
}

function handleLocalGameOver() {
  if (state.sourceMode !== 'local' || !state.manualOverride) return;
  let message = '';
  if (state.chess.isCheckmate()) {
    const winner = state.chess.turn() === 'w' ? 'Schwarz' : 'Weiß';
    message = `Schachmatt – ${winner} gewinnt.`;
    if (state.training.started && settings.autoResignOnMate) {
      message += ' Automatisch aufgegeben.';
    }
  } else if (state.chess.isStalemate()) {
    message = 'Patt – Remis.';
  } else if (state.chess.isThreefoldRepetition()) {
    message = 'Remis durch dreifache Stellungswiederholung.';
  } else if (state.chess.isInsufficientMaterial()) {
    message = 'Remis durch unzureichendes Material.';
  } else if (state.chess.isDraw()) {
    message = 'Remis.';
  }
  if (message) state.training.status = message;

  if (state.training.started && settings.autoNewGame && state.sourceMode === 'local') {
    if (state.training.autoNewTimer) clearTimeout(state.training.autoNewTimer);
    state.training.autoNewTimer = setTimeout(() => {
      state.training.autoNewTimer = null;
      startTrainingGame({ auto: true });
    }, 2200);
  }
}

// ---------------------------------------------------------------- moves

function canInteractWithBoard() {
  return state.policy.allowed && !state.review.active &&
    (state.sourceMode === 'local' || state.manualOverride);
}

function handleSquareClick(square) {
  if (!canInteractWithBoard()) return;
  if (state.sourceMode === 'local' && !state.manualOverride) {
    state.manualOverride = true;
  }
  const chess = state.chess;
  if (state.selectedSquare) {
    const moves = chess.moves({ square: state.selectedSquare, verbose: true })
      .filter((move) => move.to === square);
    if (moves.length > 0) {
      attemptUserMove(state.selectedSquare, square, null);
      return;
    }
  }
  const piece = chess.get(square);
  if (piece && piece.color === chess.turn()) {
    state.selectedSquare = square;
    state.legalTargets = chess.moves({ square, verbose: true }).map((move) => move.to);
  } else {
    state.selectedSquare = null;
    state.legalTargets = [];
  }
  scheduleRender();
}

function attemptUserMove(from, to, promotion) {
  if (!canInteractWithBoard()) return;
  const chess = state.chess;
  const candidates = chess.moves({ square: from, verbose: true }).filter((move) => move.to === to);
  if (candidates.length === 0) return;
  const needsPromotion = candidates.some((move) => Boolean(move.promotion));
  if (needsPromotion && !promotion) {
    state.pendingPromotion = { from, to };
    elements.promotionModal.hidden = false;
    return;
  }
  const chosen = promotion
    ? candidates.find((move) => move.promotion === promotion)
    : candidates.find((move) => !move.promotion) || candidates[0];
  if (!chosen) return;

  const moverColor = chess.turn();
  const beforeFen = chess.fen();
  const beforeLine = state.analysis.lines.find((line) => line.rank === 1) || state.analysis.lines[0] || null;
  const beforeScore = beforeLine ? beforeLine.score : null;
  const bestUci = beforeLine && beforeLine.pv.length > 0 ? beforeLine.pv[0] : null;
  const bestSan = beforeLine ? uciToSan(beforeFen, bestUci) : '';
  const move = chess.move({ from: chosen.from, to: chosen.to, promotion: chosen.promotion });
  if (!move) return;

  if (state.sourceMode === 'local') state.manualOverride = true;
  state.lastMove = { from: move.from, to: move.to };
  state.selectedSquare = null;
  state.legalTargets = [];
  hidePromotion();

  const comparison = {
    ply: state.moveComparisons.length + 1,
    color: moverColor,
    san: move.san,
    uci: move.lan,
    beforeFen,
    beforeScore,
    bestUci,
    bestSan,
    playedIsBest: beforeLine ? bestUci === move.lan : false,
    afterScore: null,
    loss: null,
    quality: null,
    explanation: null,
    byEngine: false,
    pending: true
  };
  state.moveComparisons.push(comparison);
  state.pendingComparison = comparison;
  handlePositionChanged({ analyze: true });
}

function hidePromotion() {
  state.pendingPromotion = null;
  elements.promotionModal.hidden = true;
}

function completePromotion(piece) {
  const pending = state.pendingPromotion;
  if (!pending) return;
  elements.promotionModal.hidden = true;
  state.pendingPromotion = null;
  attemptUserMove(pending.from, pending.to, piece);
}

// ---------------------------------------------------------------- board / local actions

function startLocalBoard() {
  invalidateEngineReply();
  state.sourceMode = 'local';
  state.manualOverride = true;
  state.hasDetected = false;
  state.detected = null;
  state.detectedKey = '';
  state.pageGameOver = false;
  state.detectionError = null;
  state.chess = new Chess();
  state.lastMove = null;
  state.moveComparisons = [];
  state.pendingComparison = null;
  state.training.started = false;
  state.training.opponentColor = null;
  state.training.status = 'Lokales Analysebrett – Engine-Hinweise verfügbar.';
  state.training.hintText = 'Noch kein Hinweis.';
  state.openingExplorer.text = 'Wähle eine Eröffnung.';
  if (state.training.autoNewTimer) clearTimeout(state.training.autoNewTimer);
  handlePositionChanged({ analyze: true });
  renderAll();
}

function startTrainingGame({ auto = false } = {}) {
  invalidateEngineReply();
  if (state.training.autoNewTimer) {
    clearTimeout(state.training.autoNewTimer);
    state.training.autoNewTimer = null;
  }
  state.sourceMode = 'local';
  state.manualOverride = true;
  state.hasDetected = false;
  state.detected = null;
  state.detectedKey = '';
  state.pageGameOver = false;
  state.detectionError = null;
  state.chess = new Chess();
  state.lastMove = null;
  state.moveComparisons = [];
  state.pendingComparison = null;
  state.training.started = true;
  const humanColor = settings.trainingColor === 'black' ? 'b' : 'w';
  state.training.opponentColor = settings.trainingOpponent
    ? (humanColor === 'w' ? 'b' : 'w')
    : null;
  state.training.hintText = 'Noch kein Hinweis.';
  state.training.status = settings.trainingOpponent
    ? `Trainingspartie gegen die Engine – du spielst ${humanColor === 'w' ? 'Weiß' : 'Schwarz'}.`
    : 'Lokale Trainingsstellung – Engine-Hinweise verfügbar.';
  state.openingExplorer.text = 'Wähle eine Eröffnung.';
  handlePositionChanged({ analyze: true });
  renderAll();
  if (auto) showToast('Neue Trainingspartie gestartet.');
}

function takeBoardVariation() {
  if (!state.policy.allowed) {
    showToast('In laufenden Partien sind Varianten deaktiviert.');
    return;
  }
  if (state.review.active) return;
  state.manualOverride = true;
  state.sourceMode = 'chesscom';
  state.training.started = false;
  state.training.opponentColor = null;
  state.training.status = 'Lokale Variante – Engine rechnet mit.';
  state.training.hintText = 'Noch kein Hinweis.';
  state.moveComparisons = [];
  state.pendingComparison = null;
  state.lastMove = null;
  handlePositionChanged({ analyze: true });
  showToast('Variante aktiv: Züge werden nicht mehr automatisch von Chess.com überschrieben.');
}

function loadFenFromInput() {
  const value = elements.fenInput.value.trim();
  if (!value) {
    showToast('Bitte eine FEN eingeben.');
    return;
  }
  let loaded;
  try {
    loaded = new Chess(value);
  } catch {
    showToast('Ungültige FEN.');
    return;
  }
  invalidateEngineReply();
  state.sourceMode = 'local';
  state.manualOverride = true;
  state.hasDetected = false;
  state.detected = null;
  state.detectedKey = '';
  state.pageGameOver = false;
  state.detectionError = null;
  state.chess = loaded;
  state.lastMove = null;
  state.moveComparisons = [];
  state.pendingComparison = null;
  state.training.started = false;
  state.training.opponentColor = null;
  state.training.status = 'FEN geladen – lokales Analysebrett.';
  state.training.hintText = 'Noch kein Hinweis.';
  handlePositionChanged({ analyze: true });
  showToast('FEN geladen.');
}

function loadDetectedBoard(detected, key) {
  invalidateEngineReply();
  const sameGame = Boolean(state.detected && state.detected.boardID &&
    state.detected.boardID === detected.boardID);
  state.detectedKey = key;
  state.detected = detected;
  state.sourceMode = 'chesscom';
  state.manualOverride = false;
  state.hasDetected = true;
  state.detectionError = null;
  state.pageGameOver = Boolean(detected.isGameOver);
  state.chess = new Chess(detected.fen);
  state.lastMove = detected.lastMove
    ? { from: detected.lastMove.from, to: detected.lastMove.to, san: detected.lastMove.san }
    : null;
  state.selectedSquare = null;
  state.legalTargets = [];
  state.hintArrow = null;
  state.opponentArrow = null;
  state.activeLineRank = 1;
  state.training.started = false;
  state.training.opponentColor = null;
  state.training.hintText = 'Noch kein Hinweis.';
  state.training.status = 'Chess.com-Stellung übernommen.';
  if (!sameGame) {
    state.moveComparisons = [];
    state.pendingComparison = null;
  }
  hidePromotion();
  applyPolicyState();
  if (shouldAnalyze()) {
    if (state.chess.isGameOver()) {
      clearAnalysisState();
    } else {
      resetAnalysisState();
      requestAnalysis();
    }
  } else {
    engine.stop();
    clearAnalysisState();
  }
  renderAll();
}

// ---------------------------------------------------------------- Chess.com browser

function updateNavButtons() {
  try {
    $('btn-back').disabled = !elements.webview.canGoBack();
    $('btn-forward').disabled = !elements.webview.canGoForward();
  } catch {
    // Webview not attached yet.
  }
}

function updateUrl(url) {
  if (!url) return;
  state.currentUrl = url;
  const mode = classifyChessComUrl(url);
  const modeChanged = mode !== state.chesscomMode;
  if (modeChanged) {
    state.chesscomMode = mode;
    if (state.sourceMode === 'chesscom' && !state.manualOverride) {
      invalidateEngineReply();
      engine.stop();
      clearAnalysisState();
      state.detected = null;
      state.detectedKey = '';
      state.hasDetected = false;
      state.pageGameOver = false;
      state.detectionError = null;
      state.chess = new Chess();
      state.lastMove = null;
      state.selectedSquare = null;
      state.legalTargets = [];
      state.moveComparisons = [];
      state.pendingComparison = null;
      state.training.started = false;
      hidePromotion();
    }
  }
  const wasAllowed = applyPolicyState();
  if (!wasAllowed && state.policy.allowed && shouldAnalyze()) requestAnalysis();
  updateNavButtons();
  scheduleRender();
}

function handleProbePayload(payload) {
  if (!payload || typeof payload !== 'object') return;
  if (payload.url) updateUrl(payload.url);

  const mode = state.chesscomMode;
  const detected = payload.present ? buildDetectedPosition(payload) : null;
  const pageOver = Boolean(payload.isGameOver) || Boolean(detected && detected.isGameOver);
  const pagePolicy = modePolicy(mode, pageOver);

  if (!pagePolicy.allowed) {
    state.pageGameOver = pageOver;
    if (detected && detected.valid) {
      const key = `locked|${detected.boardID}|${detected.fen}|${detected.moveList.length}|${detected.isGameOver}`;
      if (key !== state.detectedKey || state.sourceMode !== 'chesscom' || state.manualOverride) {
        loadDetectedBoard(detected, key);
      } else {
        applyPolicyState();
        renderAll();
      }
    } else {
      state.sourceMode = 'chesscom';
      state.manualOverride = false;
      state.detected = null;
      state.detectedKey = '';
      state.hasDetected = false;
      state.detectionError = payload.present ? 'Stellung konnte nicht eindeutig gelesen werden.' : null;
      applyPolicyState();
      renderAll();
    }
    return;
  }

  state.pageGameOver = pageOver;

  if (state.manualOverride) {
    const wasAllowed = applyPolicyState();
    if (!wasAllowed && state.policy.allowed && shouldAnalyze()) requestAnalysis();
    scheduleRender();
    return;
  }

  if (detected && detected.valid) {
    const key = `${detected.boardID}|${detected.fen}|${detected.moveList.length}|${detected.origin}|${detected.isGameOver}`;
    if (key !== state.detectedKey || state.sourceMode !== 'chesscom' || !state.hasDetected) {
      loadDetectedBoard(detected, key);
    } else {
      state.detected = detected;
      state.pageGameOver = pageOver;
      const wasAllowed = applyPolicyState();
      if (!wasAllowed && state.policy.allowed && shouldAnalyze()) requestAnalysis();
      scheduleRender();
    }
    return;
  }

  if (payload.present && detected && !detected.valid) {
    state.detectionError = `Stellung nicht eindeutig: ${detected.confidenceNote}`;
    if (state.sourceMode !== 'chesscom' || state.manualOverride) {
      state.sourceMode = 'chesscom';
      state.manualOverride = false;
      state.hasDetected = false;
      state.detected = null;
      state.detectedKey = '';
    }
    applyPolicyState();
    scheduleRender();
    return;
  }

  if (state.sourceMode === 'chesscom' && state.hasDetected) {
    state.detected = null;
    state.detectedKey = '';
    state.hasDetected = false;
    state.detectionError = null;
    state.chess = new Chess();
    state.lastMove = null;
    state.selectedSquare = null;
    state.legalTargets = [];
    state.moveComparisons = [];
    state.pendingComparison = null;
    hidePromotion();
    applyPolicyState();
    engine.stop();
    clearAnalysisState();
  }
  scheduleRender();
}

async function probeNow() {
  if (state.smokeTest || state.probePending) return;
  if (!elements.webview || typeof elements.webview.executeJavaScript !== 'function') return;
  state.probePending = true;
  try {
    const payload = await elements.webview.executeJavaScript(PROBE_SOURCE, true);
    handleProbePayload(payload);
  } catch {
    // Page still loading or navigating.
  } finally {
    state.probePending = false;
  }
}

function syncFromChessCom() {
  if (state.review.active) return;
  invalidateEngineReply();
  engine.stop();
  clearAnalysisState();
  state.sourceMode = 'chesscom';
  state.manualOverride = false;
  state.hasDetected = false;
  state.detected = null;
  state.detectedKey = '';
  state.detectionError = null;
  scheduleRender();
  if (state.smokeTest) return;
  probeNow();
  showToast('Suche Chess.com-Stellung …');
}

function setupWebview() {
  if (state.smokeTest) {
    try {
      elements.webview.src = 'about:blank';
    } catch {}
    return;
  }
  const webview = elements.webview;

  webview.addEventListener('did-start-loading', () => {
    elements.loading.hidden = false;
    elements.error.hidden = true;
  });
  webview.addEventListener('did-stop-loading', () => {
    elements.loading.hidden = true;
    updateNavButtons();
  });
  webview.addEventListener('did-finish-load', () => {
    elements.loading.hidden = true;
    updateNavButtons();
    probeNow();
  });
  webview.addEventListener('dom-ready', () => {
    try {
      const userAgent = webview.getUserAgent()
        .replace(/\sElectron\/[\d.]+/gi, '')
        .replace(/\schessmaster\/[\d.]+/gi, '');
      webview.setUserAgent(userAgent);
    } catch {}
    updateNavButtons();
    probeNow();
  });
  webview.addEventListener('did-navigate', (event) => {
    updateUrl(event.url);
    probeNow();
  });
  webview.addEventListener('did-navigate-in-page', (event) => {
    if (event.isMainFrame !== false) updateUrl(event.url);
    probeNow();
  });
  webview.addEventListener('did-fail-load', (event) => {
    if (event.errorCode === -3) return;
    if (event.isMainFrame === false) return;
    elements.loading.hidden = true;
    elements.error.hidden = false;
    elements.errorText.textContent = `${event.errorDescription || 'Unbekannter Fehler'} (${event.errorCode})`;
  });

  webview.src = 'https://www.chess.com/';
  setInterval(probeNow, 700);
}

// ---------------------------------------------------------------- rendering

function scheduleRender() {
  if (state.renderScheduled) return;
  state.renderScheduled = true;
  requestAnimationFrame(() => {
    state.renderScheduled = false;
    renderAll();
  });
}

function currentLines() {
  return state.analysis.lines || [];
}

function activeLine() {
  const lines = currentLines();
  if (!lines.length) return null;
  return lines.find((line) => line.rank === state.activeLineRank) || lines[0];
}

const sanCache = new Map();
function getSanLine(fen, pv) {
  const key = `${fen}|${(pv || []).join(' ')}`;
  if (sanCache.has(key)) return sanCache.get(key);
  const result = pvToSan(fen, pv || []);
  if (sanCache.size > 60) {
    const firstKey = sanCache.keys().next().value;
    sanCache.delete(firstKey);
  }
  sanCache.set(key, result);
  return result;
}

function buildArrows() {
  const arrows = [];
  if (!state.policy.allowed || state.review.active) return arrows;
  const fen = state.chess.fen();
  const lines = currentLines();
  const maxLines = Math.min(lines.length, settings.topMoves);
  for (let i = 0; i < maxLines; i++) {
    const line = lines[i];
    if (!line || !line.pv || !line.pv.length) continue;
    const uci = line.pv[0];
    if (!uci || uci.length < 4) continue;
    const isBest = line.rank === 1;
    const isActive = line.rank === state.activeLineRank;
    arrows.push({
      from: uci.slice(0, 2),
      to: uci.slice(2, 4),
      color: isBest ? '#8B5CF6' : '#38BDF8',
      width: isBest ? 12 : (isActive ? 9 : 7),
      opacity: isBest ? 0.92 : 0.72
    });
  }
  const firstLine = lines.find((line) => line.rank === 1) || lines[0];
  if (firstLine && firstLine.pv.length >= 2) {
    const reply = firstLine.pv[1];
    if (reply && reply.length >= 4) {
      arrows.push({
        from: reply.slice(0, 2),
        to: reply.slice(2, 4),
        color: '#F59E0B',
        width: 7,
        opacity: 0.78
      });
    }
  }
  if (state.hintArrow) arrows.push({ ...state.hintArrow });
  if (state.opponentArrow) arrows.push({ ...state.opponentArrow });
  return arrows;
}

function renderBoard() {
  if (!boardView) return;
  const chess = state.chess;
  const checkSquare = chess.inCheck() ? findKingSquare(chess.fen(), chess.turn()) : null;
  boardView.setState({
    fen: chess.fen(),
    orientation: settings.boardFlipped ? 'black' : 'white',
    interactive: canInteractWithBoard(),
    selected: state.selectedSquare,
    targets: state.legalTargets,
    lastMove: state.lastMove,
    checkSquare,
    arrows: buildArrows()
  });
}

function renderTopbar() {
  const modeMeta = PAGE_MODES[state.chesscomMode] || PAGE_MODES.other;
  elements.modeBadge.textContent = modeMeta.badge;
  elements.modeBadge.classList.toggle('locked', !state.policy.allowed);
  elements.urlText.textContent = state.currentUrl || 'https://www.chess.com/';

  let statusText = 'Engine startet …';
  let statusClass = '';
  if (state.engineStatus.state === 'ready' || engine.engineReady) {
    statusText = state.analysis.thinking ? 'Stockfish rechnet …' : 'Stockfish bereit';
    statusClass = 'ready';
  } else if (state.engineStatus.state === 'error') {
    statusText = 'Engine-Fehler';
    statusClass = 'error';
  } else if (state.engineStatus.state === 'initializing') {
    statusText = 'Engine initialisiert …';
  }
  elements.engineStatus.textContent = statusText;
  elements.engineStatus.className = `status-pill ${statusClass}`.trim();

  const blocked = !state.policy.allowed;
  elements.fairplayBanner.hidden = !blocked;
  if (blocked) elements.fairplayText.textContent = state.policy.reason || '';
}

function renderPositionStatus() {
  const chess = state.chess;
  let text = '';
  let invalid = false;
  if (state.review.active) {
    text = 'PGN-Analyse läuft – bitte warten …';
  } else if (!state.policy.allowed) {
    const meta = PAGE_MODES[state.chesscomMode] || PAGE_MODES.other;
    text = `🔒 ${meta.label}: laufende Partie – Engine-Hilfen, automatische Züge und Trainingshilfen sind deaktiviert.`;
  } else if (state.sourceMode === 'local') {
    const turn = chess.turn() === 'w' ? 'Weiß' : 'Schwarz';
    const extra = chess.isGameOver()
      ? (chess.isCheckmate() ? ' · Schachmatt' : ' · Partie beendet')
      : (chess.inCheck() ? ' · Schach' : '');
    text = `Lokales Brett · ${turn} am Zug${extra}`;
  } else if (state.hasDetected && state.detected) {
    const origin = state.detected.origin === 'history'
      ? 'FEN verifiziert (Zughistorie)'
      : 'FEN geschätzt (Struktur)';
    const over = state.detected.isGameOver || chess.isGameOver() ? ' · Partie beendet' : '';
    text = `Chess.com · ${PAGE_MODES[state.chesscomMode]?.label || 'Brett'} · ${origin} · ${chess.turn() === 'w' ? 'Weiß' : 'Schwarz'} am Zug${over}`;
  } else if (state.detectionError) {
    text = `Chess.com · ${state.detectionError}`;
    invalid = true;
  } else {
    text = 'Chess.com · Keine Stellung erkannt. Nutze ein Analysebrett oder starte ein lokales Brett.';
  }
  elements.positionStatus.textContent = text;
  elements.positionStatus.classList.toggle('invalid', invalid);
}

function renderAnalysis() {
  const blocked = !state.policy.allowed || state.review.active;
  const lines = blocked ? [] : currentLines();
  const first = lines[0] || null;
  const line = blocked ? null : activeLine();

  if (first && first.score) {
    elements.evalChip.textContent = formatScore(first.score);
    const probability = scoreToWinProbability(first.score);
    elements.evalFill.style.height = `${Math.max(2, Math.min(98, Math.round(probability * 100)))}%`;
  } else {
    elements.evalChip.textContent = blocked ? '🔒' : '–';
    elements.evalFill.style.height = '50%';
  }

  if (line && line.pv.length) {
    const san = getSanLine(state.chess.fen(), line.pv).san;
    elements.bestMoveSan.textContent = san[0] || '–';
    elements.bestMovePv.textContent = san.slice(1).join(' ') || '';
  } else {
    elements.bestMoveSan.textContent = blocked ? '🔒' : '–';
    elements.bestMovePv.textContent = '';
  }

  if (blocked) {
    elements.analysisProgress.textContent = state.review.active ? 'PGN wird ausgewertet …' : 'Engine-Hilfen in dieser Partie deaktiviert.';
  } else if (state.sourceMode === 'chesscom' && !state.hasDetected) {
    elements.analysisProgress.textContent = 'Kein Chess.com-Brett erkannt.';
  } else if (state.chess.isGameOver()) {
    elements.analysisProgress.textContent = state.chess.isCheckmate() ? 'Schachmatt – Partie beendet.' : 'Partie beendet.';
  } else if (state.analysis.thinking) {
    const depthText = state.analysis.depth ? ` · Tiefe ${state.analysis.depth}` : '';
    elements.analysisProgress.textContent = `Engine rechnet …${depthText}`;
  } else if (lines.length) {
    elements.analysisProgress.textContent = `Analyse aktiv · Tiefe ${state.analysis.depth || first?.depth || 0}`;
  } else {
    elements.analysisProgress.textContent = engine.engineReady ? 'Warte auf Stellung …' : 'Engine startet …';
  }

  elements.metricDepth.textContent = blocked || !state.analysis.depth ? '–' : String(state.analysis.depth);
  elements.metricNps.textContent = blocked || !state.analysis.nps ? '–' : formatInteger(state.analysis.nps);
  if (blocked) {
    elements.metricHash.textContent = '–';
  } else {
    const used = state.analysis.hashfull > 0
      ? ` (${Math.min(100, Math.round(state.analysis.hashfull / 10))}% genutzt)`
      : '';
    elements.metricHash.textContent = `${settings.hashMB} MB${used}`;
  }
  elements.metricTime.textContent = blocked || !state.analysis.timeMs
    ? '–'
    : `${(state.analysis.timeMs / 1000).toFixed(2)} s`;

  elements.multipvLabel.textContent = `MultiPV ${settings.topMoves}`;

  if (blocked) {
    elements.topMoves.innerHTML = `<li class="muted">${state.review.active ? 'PGN-Analyse läuft …' : 'Engine-Hilfen in dieser Partie deaktiviert.'}</li>`;
  } else if (!lines.length) {
    elements.topMoves.innerHTML = '<li class="muted">Noch keine Analyse.</li>';
  } else {
    const sorted = lines.slice().sort((a, b) => a.rank - b.rank);
    elements.topMoves.innerHTML = sorted.map((item) => {
      const san = getSanLine(state.chess.fen(), item.pv).san;
      const active = item.rank === state.activeLineRank ? ' active' : '';
      return `<li class="top-move${active}" data-rank="${item.rank}">
        <span class="rank">#${item.rank}</span>
        <span class="san">${escapeHtml(san[0] || '–')}</span>
        <span class="pv">${escapeHtml(san.slice(1).join(' '))}</span>
        <span class="score">${escapeHtml(formatScore(item.score))}</span>
        <span class="depth">T${escapeHtml(item.depth ?? state.analysis.depth ?? 0)}</span>
      </li>`;
    }).join('');
  }

  if (document.activeElement !== elements.fenInput) {
    elements.fenInput.value = state.chess.fen();
  }
}

function qualityBadge(comparison) {
  if (comparison.byEngine) {
    return '<span class="quality-badge quality-pending">Engine</span>';
  }
  if (comparison.pending) {
    return '<span class="quality-badge quality-pending">…</span>';
  }
  const quality = comparison.quality || 'good';
  return `<span class="quality-badge quality-${quality}">${escapeHtml(QUALITY_LABELS[quality] || '–')}</span>`;
}

function moveRowHtml(comparison) {
  const meta = comparison.byEngine
    ? 'automatischer Zug'
    : comparison.pending
      ? 'Bewertung läuft …'
      : comparison.loss != null
        ? `−${(comparison.loss / 100).toFixed(2)}${comparison.bestSan ? ` · best ${comparison.bestSan}` : ''}`
        : '–';
  return `<div class="move-row">
    <span class="ply">${comparison.ply}</span>
    <span class="san">${escapeHtml(comparison.san)}</span>
    ${qualityBadge(comparison)}
    <span class="meta">${escapeHtml(meta)}</span>
  </div>`;
}

function renderMoveQuality() {
  const comparisons = state.moveComparisons;
  elements.movesCount.textContent = `${comparisons.length} ${comparisons.length === 1 ? 'Zug' : 'Züge'}`;
  if (!comparisons.length) {
    elements.playedMoves.innerHTML = '<span class="muted">Noch keine Züge gespielt.</span>';
  } else {
    elements.playedMoves.innerHTML = comparisons.map(moveRowHtml).join('');
  }

  const latest = comparisons.slice().reverse().find((item) => !item.byEngine);
  if (latest) {
    elements.lastMoveQuality.hidden = false;
    const lossText = latest.loss != null ? ` Bewertungsverlust: ${(latest.loss / 100).toFixed(2)} Bauern.` : '';
    elements.lastMoveQuality.innerHTML = `<strong>${escapeHtml(latest.san)} ${qualityBadge(latest)}</strong>${escapeHtml(latest.explanation || '')}${escapeHtml(lossText)}`;
  } else {
    elements.lastMoveQuality.hidden = true;
    elements.lastMoveQuality.innerHTML = '';
  }

  const ownMoves = comparisons.filter((item) => !item.byEngine);
  elements.trainingMoveCount.textContent = `${ownMoves.length} ${ownMoves.length === 1 ? 'Zug' : 'Züge'}`;
  const errors = ownMoves.filter((item) => !item.pending &&
    (item.quality === 'inaccuracy' || item.quality === 'mistake' || item.quality === 'blunder'));
  if (!ownMoves.length) {
    elements.trainingErrors.innerHTML = '<span class="muted">Noch keine Züge in dieser Trainingspartie.</span>';
  } else if (!errors.length) {
    elements.trainingErrors.innerHTML = '<span class="muted">Keine Fehler erkannt – weiter so.</span>';
  } else {
    elements.trainingErrors.innerHTML = errors.map((item) => {
      const detail = `${item.explanation || ''}${item.loss != null ? ` (−${(item.loss / 100).toFixed(2)})` : ''}`;
      return `<div class="move-row">
        <span class="ply">${item.ply}</span>
        <span class="san">${escapeHtml(item.san)}</span>
        ${qualityBadge(item)}
        <span class="meta" title="${escapeHtml(detail)}">${escapeHtml(detail)}</span>
      </div>`;
    }).join('');
  }
}

function renderTraining() {
  const blocked = !state.policy.allowed;
  elements.trainingLock.hidden = !blocked;
  elements.trainingStatus.textContent = state.training.status;
  elements.trainingHintText.textContent = state.training.hintText || 'Noch kein Hinweis.';
  elements.openingExplorerStatus.textContent = state.openingExplorer.text;

  const blockedAll = blocked || state.review.active;
  const local = state.sourceMode === 'local';
  const setDisabled = (id, disabled) => {
    const el = $(id);
    if (el) el.disabled = Boolean(disabled);
  };
  setDisabled('btn-hint', blockedAll);
  setDisabled('btn-show-best', blockedAll);
  setDisabled('btn-show-reply', blockedAll);
  setDisabled('btn-play-best', blockedAll || !local);
  setDisabled('btn-training-new', blockedAll);
  setDisabled('btn-training-undo', blockedAll || !local);
  setDisabled('btn-training-reset', blockedAll || !local);
  setDisabled('btn-take-board', blockedAll || local);
  setDisabled('btn-local-start', state.review.active);
  setDisabled('btn-sync-chesscom', state.review.active || (state.sourceMode === 'chesscom' && !state.manualOverride));
  setDisabled('btn-review-pgn', state.review.active || blocked);
  setDisabled('btn-load-fen', state.review.active);
  setDisabled('btn-back', !safeCanGoBack());
  setDisabled('btn-forward', !safeCanGoForward());
}

function safeCanGoBack() {
  try {
    return Boolean(elements.webview.canGoBack());
  } catch {
    return false;
  }
}

function safeCanGoForward() {
  try {
    return Boolean(elements.webview.canGoForward());
  } catch {
    return false;
  }
}

function renderOpeningInfo() {
  const found = findOpening(state.chess.history(), openings);
  if (!found) {
    elements.openingInfo.textContent = 'Keine erkannte Eröffnung.';
    return;
  }
  const opening = found.opening;
  const next = found.nextMove
    ? `Nächster Zug der Linie: <b>${escapeHtml(found.nextMove)}</b>`
    : 'Linie abgeschlossen.';
  elements.openingInfo.innerHTML = `<strong>${escapeHtml(opening.name)}</strong> (${escapeHtml(opening.eco)})<br>${escapeHtml(opening.description || '')}<br><span class="muted">${found.matched} Züge der Linie gespielt. ${next}</span>`;
}

function renderEngineInfo() {
  const profile = profiles.find((item) => item.id === settings.engineProfile);
  const statusLabel = state.engineStatus.state === 'ready' || engine.engineReady
    ? 'bereit'
    : state.engineStatus.state === 'error'
      ? `Fehler: ${state.engineStatus.message || 'unbekannt'}`
      : 'startet …';
  const strength = settings.limitStrength
    ? `Elo ${settings.engineElo}${settings.skillLevel >= 0 ? `, Skill ${settings.skillLevel}` : ''}`
    : 'volle Stärke';
  const depthText = settings.searchDepth > 0
    ? `Suchdepth ${settings.searchDepth}`
    : `Zugzeit ${effectiveMoveTimeSeconds(settings).toFixed(1)} s`;
  elements.engineInfo.innerHTML = [
    `Status: ${escapeHtml(statusLabel)}`,
    `Profil: ${escapeHtml(profile ? profile.label : settings.engineProfile)}`,
    `Stockfish ${escapeHtml(appInfo.stockfishVersion)} · ${escapeHtml(appInfo.platform)}`,
    `Hash ${settings.hashMB} MB · MultiPV ${settings.topMoves}`,
    `${escapeHtml(depthText)} · ${escapeHtml(strength)}`,
    `Engine-Dateien: ${profile && profile.downloaded ? 'heruntergeladen' : 'im App-Paket enthalten'}`
  ].join('<br>');

  elements.clockEffective.textContent = settings.clockBasedMoveTime
    ? `Effektive Zugzeit: ${effectiveMoveTimeSeconds(settings).toFixed(1)} s (Uhr ${settings.clockTimeSeconds}s + ${settings.clockIncrementSeconds}s Inkrement)`
    : `Effektive Zugzeit: ${effectiveMoveTimeSeconds(settings).toFixed(1)} s`;

  elements.metricHash.title = `Hash ${settings.hashMB} MB`;
}

function renderAll() {
  renderTopbar();
  renderPositionStatus();
  renderBoard();
  renderAnalysis();
  renderMoveQuality();
  renderTraining();
  renderOpeningInfo();
  renderEngineInfo();
}

// ---------------------------------------------------------------- settings UI

function syncSettingsUI() {
  for (const [key, id, type] of settingControls) {
    const el = $(id);
    if (!el) continue;
    if (type === 'checkbox') {
      el.checked = Boolean(settings[key]);
    } else if (type === 'select') {
      el.value = String(settings[key]);
    } else {
      el.value = String(settings[key]);
    }
  }
  elements.engineSelect.innerHTML = profiles.map((profile) =>
    `<option value="${escapeHtml(profile.id)}">${escapeHtml(profile.label)}${profile.downloaded ? ' (heruntergeladen)' : ''}</option>`
  ).join('');
  elements.engineSelect.value = settings.engineProfile;

  const limitRow = elements.setSkill.closest('.setting-row');
  const eloRow = elements.setElo.closest('.setting-row');
  elements.setSkill.disabled = !settings.limitStrength;
  elements.setElo.disabled = !settings.limitStrength;
  if (limitRow) limitRow.classList.toggle('disabled', !settings.limitStrength);
  if (eloRow) eloRow.classList.toggle('disabled', !settings.limitStrength);
}

function queueSave() {
  if (state.saveTimer) clearTimeout(state.saveTimer);
  state.saveTimer = setTimeout(async () => {
    state.saveTimer = null;
    try {
      const result = await api.saveSettings(settings);
      if (result && result.ok === false) {
        showToast(`Speichern fehlgeschlagen: ${result.error || 'unbekannt'}`);
      }
    } catch (error) {
      showToast(`Speichern fehlgeschlagen: ${error.message || error}`);
    }
  }, 220);
}

async function saveNow() {
  if (state.saveTimer) {
    clearTimeout(state.saveTimer);
    state.saveTimer = null;
  }
  return api.saveSettings(settings);
}

const engineAffectingKeys = new Set([
  'limitStrength', 'moveTimeSeconds', 'searchDepth', 'hashMB', 'skillLevel',
  'topMoves', 'engineElo', 'clockBasedMoveTime', 'clockTimeSeconds', 'clockIncrementSeconds'
]);

async function applySettingChange(key, previousProfile) {
  if (key === 'engineProfile' && previousProfile && previousProfile !== settings.engineProfile) {
    await restartEngine();
    return;
  }
  if (key === 'sidebarVisible') {
    applySidebar();
    return;
  }
  if (!engineAffectingKeys.has(key)) {
    if (key === 'showArrows' || key === 'boardFlipped' || key === 'trainingOpponent' || key === 'trainingColor') {
      renderAll();
    }
    return;
  }
  if (engine.engineReady) {
    engine.applyOptions(settings);
  } else {
    engine.currentSettings = settings;
  }
  if (shouldAnalyze() && !state.chess.isGameOver()) {
    resetAnalysisState();
    requestAnalysis();
  }
  scheduleRender();
}

async function restartEngine() {
  engine.currentSettings = settings;
  engine.stop();
  await engine.start(settings.engineProfile);
  engine.currentSettings = settings;
  scheduleRender();
}

async function refreshProfiles() {
  try {
    profiles = await api.engine.profiles();
    syncSettingsUI();
    renderEngineInfo();
  } catch {}
}

function setupSettingsControls() {
  for (const [key, id, type] of settingControls) {
    const el = $(id);
    if (!el) continue;
    const eventName = 'change';
    el.addEventListener(eventName, () => {
      const previousProfile = settings.engineProfile;
      let raw;
      if (type === 'checkbox') raw = el.checked;
      else if (type === 'number') raw = Number(el.value);
      else raw = el.value;
      settings = normalizeSettings({ ...settings, [key]: raw });
      syncSettingsUI();
      queueSave();
      renderEngineInfo();
      applySettingChange(key, previousProfile);
    });
  }

  elements.engineSelect.addEventListener('change', () => {
    const previousProfile = settings.engineProfile;
    settings = normalizeSettings({ ...settings, engineProfile: elements.engineSelect.value });
    syncSettingsUI();
    queueSave();
    renderEngineInfo();
    applySettingChange('engineProfile', previousProfile);
    showToast('Engine wird gewechselt …');
  });

  $('btn-reset-settings').addEventListener('click', async () => {
    const previousProfile = settings.engineProfile;
    settings = normalizeSettings({});
    syncSettingsUI();
    await saveNow();
    renderEngineInfo();
    if (previousProfile !== settings.engineProfile) {
      await restartEngine();
    } else {
      if (engine.engineReady) engine.applyOptions(settings);
      else engine.currentSettings = settings;
      if (shouldAnalyze() && !state.chess.isGameOver()) {
        resetAnalysisState();
        requestAnalysis();
      }
    }
    applySidebar();
    scheduleRender();
    renderAll();
    showToast('Einstellungen zurückgesetzt.');
  });

  $('btn-redownload').addEventListener('click', async () => {
    const button = $('btn-redownload');
    button.disabled = true;
    elements.downloadWrap.hidden = false;
    elements.downloadFill.style.width = '0%';
    elements.downloadText.textContent = 'Download wird gestartet …';
    try {
      const result = await api.engine.redownload(settings.engineProfile);
      if (result && result.ok) {
        elements.downloadFill.style.width = '100%';
        elements.downloadText.textContent = 'Engine erfolgreich heruntergeladen.';
        await refreshProfiles();
        await restartEngine();
        showToast('Engine heruntergeladen und neu gestartet.');
      } else {
        elements.downloadText.textContent = `Download fehlgeschlagen: ${result?.error || 'unbekannter Fehler'}`;
        showToast('Engine-Download fehlgeschlagen.');
      }
    } catch (error) {
      elements.downloadText.textContent = `Download fehlgeschlagen: ${error.message || error}`;
      showToast('Engine-Download fehlgeschlagen.');
    } finally {
      button.disabled = false;
    }
  });

  api.engine.onDownloadProgress((progress) => {
    if (!progress) return;
    elements.downloadWrap.hidden = false;
    const percent = Math.max(0, Math.min(100, Number(progress.percent) || 0));
    elements.downloadFill.style.width = `${percent}%`;
    elements.downloadText.textContent = `${progress.status || 'Lade …'} ${progress.file || ''} (${percent}%)`;
  });
}

function applySidebar() {
  elements.sidebar.classList.toggle('collapsed', !settings.sidebarVisible);
  $('btn-sidebar').textContent = settings.sidebarVisible ? 'Panel ausblenden' : 'Panel einblenden';
}

// ---------------------------------------------------------------- training actions

function bestLine() {
  const lines = currentLines();
  return lines.find((line) => line.rank === 1) || lines[0] || null;
}

function showHint(prefix = 'Hinweis') {
  if (!state.policy.allowed) {
    showToast('In laufenden Partien sind Hinweise deaktiviert.');
    return;
  }
  if (state.review.active) return;
  const line = bestLine();
  if (!line || !line.pv || !line.pv.length) {
    showToast('Noch keine Engine-Bewertung vorhanden.');
    return;
  }
  const san = getSanLine(state.chess.fen(), [line.pv[0]]).san[0] || line.pv[0];
  const uci = line.pv[0];
  state.hintArrow = {
    from: uci.slice(0, 2),
    to: uci.slice(2, 4),
    color: '#22C55E',
    width: 10
  };
  const text = `${prefix}: ${san} (${formatScore(line.score)}, Tiefe ${line.depth || state.analysis.depth || 0})`;
  state.training.hintText = text;
  state.training.status = text;
  renderAll();
  showToast(text);
}

function showOpponentReply() {
  if (!state.policy.allowed) {
    showToast('In laufenden Partien sind Hinweise deaktiviert.');
    return;
  }
  if (state.review.active) return;
  const line = bestLine();
  if (!line || !line.pv || line.pv.length < 2) {
    showToast('Keine gegnerische Antwort verfügbar.');
    return;
  }
  const fen = state.chess.fen();
  const bestSan = uciToSan(fen, line.pv[0]) || line.pv[0];
  const afterBest = pvToSan(fen, [line.pv[0]]).finalFen;
  const replySan = uciToSan(afterBest, line.pv[1]) || line.pv[1];
  const reply = line.pv[1];
  state.opponentArrow = {
    from: reply.slice(0, 2),
    to: reply.slice(2, 4),
    color: '#F59E0B',
    width: 8
  };
  const text = `Beste Antwort nach ${bestSan}: ${replySan}`;
  state.training.hintText = text;
  state.training.status = text;
  renderAll();
  showToast(text);
}

function playBestMove() {
  if (!state.policy.allowed) {
    showToast('In laufenden Partien sind automatische Züge deaktiviert.');
    return;
  }
  if (state.sourceMode !== 'local') {
    showToast('Automatische Züge sind nur im lokalen Training erlaubt.');
    return;
  }
  if (state.review.active) return;
  const line = bestLine();
  if (!line || !line.pv || !line.pv.length) {
    showToast('Noch keine Engine-Bewertung vorhanden.');
    return;
  }
  const move = applyUciMove(line.pv[0], { byEngine: true });
  if (!move) {
    showToast('Engine-Zug ist nicht legal.');
    return;
  }
  state.training.status = `Bester Zug ${move.san} gespielt.`;
  handlePositionChanged({ analyze: true });
}

function undoTrainingMove() {
  if (state.sourceMode !== 'local') {
    showToast('Zug zurück ist nur im lokalen Training verfügbar.');
    return;
  }
  if (state.review.active) return;
  if (state.chess.history().length === 0) {
    showToast('Keine Züge zum Zurücknehmen.');
    return;
  }
  invalidateEngineReply();
  const humanColor = settings.trainingColor === 'black' ? 'b' : 'w';
  let undone = 0;
  while (state.chess.history().length > 0) {
    const move = state.chess.undo();
    if (!move) break;
    undone += 1;
    if (state.moveComparisons.length > 0) state.moveComparisons.pop();
    state.pendingComparison = null;
    if (!settings.trainingOpponent || state.chess.turn() === humanColor) break;
  }
  const history = state.chess.history({ verbose: true });
  const last = history.length ? history[history.length - 1] : null;
  state.lastMove = last ? { from: last.from, to: last.to, san: last.san } : null;
  state.training.status = `${undone} Zug${undone === 1 ? '' : 'züge'} zurückgenommen.`;
  handlePositionChanged({ analyze: true });
}

// ---------------------------------------------------------------- PGN review

function updateReviewProgress(value) {
  state.review.progress = value;
  elements.reviewProgress.hidden = false;
  elements.reviewFill.style.width = `${Math.round(value * 100)}%`;
}

function finishPgnReview() {
  state.review.active = false;
  elements.reviewProgress.hidden = true;
  applyPolicyState();
  if (shouldAnalyze() && !state.chess.isGameOver()) {
    resetAnalysisState();
    requestAnalysis();
  }
  renderAll();
}

async function startPgnReview(text) {
  if (state.review.active) return;
  if (!state.policy.allowed) {
    showToast('Während laufender Partien ist die PGN-Analyse deaktiviert.');
    return;
  }
  const pgn = String(text || '').trim();
  if (!pgn) {
    showToast('Bitte PGN einfügen oder eine Datei wählen.');
    return;
  }
  let loaded;
  try {
    loaded = new Chess();
    loaded.loadPgn(pgn);
  } catch (error) {
    showToast(`PGN konnte nicht gelesen werden: ${error.message || error}`);
    return;
  }
  const history = loaded.history({ verbose: true });
  if (!history.length) {
    showToast('Das PGN enthält keine Züge.');
    return;
  }

  invalidateEngineReply();
  engine.stop();
  state.review.active = true;
  state.review.results = [];
  updateReviewProgress(0);
  elements.reviewSummary.textContent = `Analysiere ${history.length} Züge …`;
  clearAnalysisState();
  applyPolicyState();
  renderAll();

  const positions = [];
  for (let i = 0; i < history.length; i++) {
    const move = history[i];
    if (i === 0) {
      const startFen = move.before || new Chess().fen();
      const startTurn = move.color || new Chess(startFen).turn();
      positions.push({ fen: startFen, turn: startTurn });
    }
    positions.push({ fen: move.after, turn: move.color === 'w' ? 'b' : 'w' });
  }

  const reviewSettings = normalizeSettings({
    ...settings,
    searchDepth: 8,
    topMoves: 1,
    limitStrength: false,
    clockBasedMoveTime: false
  });

  try {
    if (!engine.engineReady) await waitFor(() => engine.engineReady, 15000, 50);
    const evaluations = [];
    for (let i = 0; i < positions.length; i++) {
      if (!state.review.active) break;
      const pos = positions[i];
      let snapshot = null;
      try {
        snapshot = await engine.analyzeOnce(pos.fen, reviewSettings, pos.turn, 15000);
      } catch {
        snapshot = null;
      }
      const line = snapshot ? (snapshot.lines.find((item) => item.rank === 1) || snapshot.lines[0]) : null;
      evaluations.push({
        fen: pos.fen,
        turn: pos.turn,
        score: line ? line.score : null,
        bestUci: snapshot ? (snapshot.bestMove || line?.pv?.[0] || null) : null
      });
      updateReviewProgress((i + 1) / positions.length);
      if (i % 3 === 0) await wait(0);
    }

    if (!state.review.active) return;
    const thresholds = qualityThresholds(settings);
    const results = [];
    for (let i = 0; i < history.length; i++) {
      const move = history[i];
      const before = evaluations[i];
      const after = evaluations[i + 1];
      let loss = null;
      let quality = 'good';
      const playedIsBest = Boolean(before?.bestUci && before.bestUci === move.lan);
      if (before?.score && after?.score) {
        loss = moveLossForMover({
          beforeWhiteScore: before.score,
          afterWhiteScore: after.score,
          moverColor: move.color,
          whiteScoreToCentipawns
        });
        quality = playedIsBest ? 'best' : classifyLoss(loss, thresholds);
      } else if (playedIsBest) {
        quality = 'best';
        loss = 0;
      }
      const bestSan = before?.bestUci ? uciToSan(before.fen, before.bestUci) : '';
      const explanation = explainMove({
        san: move.san,
        bestSan,
        loss,
        quality,
        playedIsEngineBest: playedIsBest
      });
      results.push({
        ply: i + 1,
        color: move.color,
        san: move.san,
        uci: move.lan,
        loss,
        quality,
        bestSan,
        explanation
      });
    }
    state.review.results = results;

    const counts = { best: 0, good: 0, inaccuracy: 0, mistake: 0, blunder: 0 };
    results.forEach((item) => { counts[item.quality] = (counts[item.quality] || 0) + 1; });
    const summary = `<strong>Auswertung abgeschlossen:</strong> ${counts.inaccuracy} Ungenauigkeiten, ${counts.mistake} Fehler, ${counts.blunder} grobe Fehler, ${counts.best} beste Züge.`;
    const rows = results
      .filter((item) => item.quality !== 'best' && item.quality !== 'good')
      .map((item) => `<div class="move-row">
        <span class="ply">${item.ply}</span>
        <span class="san">${escapeHtml(item.san)}</span>
        <span class="quality-badge quality-${item.quality}">${escapeHtml(QUALITY_LABELS[item.quality] || '–')}</span>
        <span class="meta" title="${escapeHtml(item.explanation)}">${escapeHtml(item.bestSan ? `best ${item.bestSan}` : item.explanation)}</span>
      </div>`).join('');
    elements.reviewSummary.innerHTML = `${summary}<div class="review-list">${rows || '<span class="muted">Keine auffälligen Züge.</span>'}</div>`;
  } catch (error) {
    elements.reviewSummary.textContent = `Analyse fehlgeschlagen: ${error.message || error}`;
  } finally {
    finishPgnReview();
  }
}

// ---------------------------------------------------------------- opening explorer

function populateOpenings() {
  const options = ['<option value="">Eröffnung wählen …</option>'];
  for (const opening of openings) {
    options.push(`<option value="${escapeHtml(opening.id)}">${escapeHtml(opening.name)} (${escapeHtml(opening.eco)})</option>`);
  }
  elements.openingSelect.innerHTML = options.join('');
}

function loadOpeningPosition(openingId, ply) {
  const opening = openings.find((item) => item.id === openingId);
  if (!opening) {
    showToast('Bitte eine Eröffnung wählen.');
    return;
  }
  const moves = Array.isArray(opening.moves) ? opening.moves : [];
  const target = Math.max(0, Math.min(moves.length, ply));
  const chess = new Chess();
  let played = 0;
  for (let i = 0; i < target; i++) {
    try {
      const move = chess.move(moves[i]);
      if (!move) break;
      played += 1;
    } catch {
      break;
    }
  }
  invalidateEngineReply();
  state.sourceMode = 'local';
  state.manualOverride = true;
  state.hasDetected = false;
  state.detected = null;
  state.detectedKey = '';
  state.pageGameOver = false;
  state.detectionError = null;
  state.chess = chess;
  state.lastMove = null;
  const history = chess.history({ verbose: true });
  if (history.length) {
    const last = history[history.length - 1];
    state.lastMove = { from: last.from, to: last.to, san: last.san };
  }
  state.moveComparisons = [];
  state.pendingComparison = null;
  state.training.started = false;
  state.training.opponentColor = null;
  state.training.hintText = 'Noch kein Hinweis.';
  state.openingExplorer.openingId = openingId;
  state.openingExplorer.ply = played;
  state.openingExplorer.text = `${opening.name} (${opening.eco}) – Zug ${played}/${moves.length}`;
  state.training.status = `Eröffnung geladen: ${opening.name} (${opening.eco}).`;
  handlePositionChanged({ analyze: true });
  renderAll();
}

function changeOpeningPly(delta) {
  const openingId = state.openingExplorer.openingId || elements.openingSelect.value;
  const opening = openings.find((item) => item.id === openingId);
  if (!opening) {
    showToast('Bitte zuerst eine Eröffnung laden.');
    return;
  }
  const maxPly = Array.isArray(opening.moves) ? opening.moves.length : 0;
  const nextPly = Math.max(0, Math.min(maxPly, state.openingExplorer.ply + delta));
  loadOpeningPosition(openingId, nextPly);
}

// ---------------------------------------------------------------- smoke test

async function runSmokeTest() {
  try {
    const ready = await waitFor(() => engine.engineReady, 18000, 60);
    if (!ready) throw new Error('Engine wurde nicht rechtzeitig bereit.');
    const requiredIds = [
      'chesscom', 'board-container', 'eval-bar', 'top-moves', 'metric-depth',
      'btn-hint', 'set-hash', 'sidebar', 'fairplay-banner', 'training-status'
    ];
    for (const id of requiredIds) {
      if (!$(id)) throw new Error(`DOM-Element fehlt: ${id}`);
    }
    startLocalBoard();
    const boardSvg = document.querySelector('#board-container svg');
    if (!boardSvg) throw new Error('Schachbrett wurde nicht gerendert.');
    if (document.querySelectorAll('#board-container [data-square]').length !== 64) {
      throw new Error('Schachbrett hat nicht 64 Felder.');
    }

    const reviewSettings = normalizeSettings({
      ...settings,
      searchDepth: 6,
      topMoves: 3,
      limitStrength: false,
      clockBasedMoveTime: false
    });
    const startFen = new Chess().fen();
    const snapshot = await engine.analyzeOnce(startFen, reviewSettings, 'w', 20000);
    if (!snapshot || !snapshot.bestMove) throw new Error('Kein bester Zug von Stockfish.');
    if (!snapshot.lines || snapshot.lines.length < 1) throw new Error('Keine Engine-Hauptvarianten.');
    state.analysis.lines = snapshot.lines;
    state.analysis.bestMove = snapshot.bestMove;
    state.analysis.depth = snapshot.depth;
    state.analysis.nps = snapshot.nps;
    state.analysis.timeMs = snapshot.timeMs;
    state.analysis.thinking = false;
    renderAll();

    $('btn-hint').click();
    if (!state.hintArrow && !state.training.hintText.includes('Hinweis')) {
      throw new Error('Hinweis-Schaltfläche hat keinen Vorschlag erzeugt.');
    }

    if (modePolicy('live', false).allowed) throw new Error('Live-Policy ist nicht gesperrt.');
    if (modePolicy('daily', false).allowed) throw new Error('Daily-Policy ist nicht gesperrt.');
    if (!modePolicy('analysis', false).allowed) throw new Error('Analysebrett-Policy ist gesperrt.');
    if (!modePolicy('bot', false).allowed) throw new Error('Bot-Policy ist gesperrt.');
    if (!modePolicy('live', true).allowed) throw new Error('Beendete Live-Partie ist gesperrt.');

    const payload = {
      present: true,
      placement: 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR',
      sideToMove: 'b',
      moves: ['e4'],
      userColor: 'w',
      isGameOver: false,
      boardID: 'smoke',
      flipped: false,
      url: 'https://www.chess.com/analysis',
      title: 'Smoke'
    };
    const detected = buildDetectedPosition(payload);
    if (!detected || !detected.valid || detected.origin !== 'history') {
      throw new Error('Stellungserkennung ist fehlgeschlagen.');
    }

    settings = normalizeSettings({ ...settings, topMoves: 3 });
    const saved = await saveNow();
    if (!saved || !saved.ok) throw new Error('Einstellungen konnten nicht gespeichert werden.');

    const result = {
      ok: true,
      details: {
        engine: 'Stockfish',
        bestMove: snapshot.bestMove,
        lines: snapshot.lines.length,
        depth: snapshot.depth,
        boardSquares: 64,
        hint: true,
        policy: true,
        detection: detected.origin
      }
    };
    api.smokeResult(result);
  } catch (error) {
    api.smokeResult({ ok: false, error: String(error && error.message ? error.message : error) });
  }
}

// ---------------------------------------------------------------- UI wiring

const tabButtons = Array.from(document.querySelectorAll('.sidebar-tab'));
for (const button of tabButtons) {
  button.addEventListener('click', () => {
    const tab = button.dataset.tab;
    tabButtons.forEach((item) => item.classList.toggle('active', item === button));
    document.querySelectorAll('.tab-panel').forEach((panel) => {
      panel.classList.toggle('active', panel.id === `tab-${tab}`);
    });
  });
}

boardView = new ChessBoardView(elements.boardContainer, {
  onSquareClick: handleSquareClick
});

elements.topMoves.addEventListener('click', (event) => {
  const row = event.target.closest('.top-move');
  if (!row) return;
  const rank = Number.parseInt(row.dataset.rank, 10);
  if (Number.isFinite(rank) && rank > 0) {
    state.activeLineRank = rank;
    renderAll();
  }
});

document.querySelectorAll('[data-promotion]').forEach((button) => {
  button.addEventListener('click', () => completePromotion(button.dataset.promotion));
});
$('btn-promotion-cancel').addEventListener('click', hidePromotion);
elements.promotionModal.addEventListener('click', (event) => {
  if (event.target === elements.promotionModal) hidePromotion();
});
window.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') hidePromotion();
});

$('btn-back').addEventListener('click', () => {
  try {
    if (elements.webview.canGoBack()) elements.webview.goBack();
  } catch {}
});
$('btn-forward').addEventListener('click', () => {
  try {
    if (elements.webview.canGoForward()) elements.webview.goForward();
  } catch {}
});
$('btn-reload').addEventListener('click', () => {
  try {
    elements.error.hidden = true;
    elements.webview.reload();
  } catch {}
});
$('btn-home').addEventListener('click', () => {
  try {
    elements.error.hidden = true;
    elements.webview.loadURL('https://www.chess.com/');
  } catch {}
});
$('btn-retry-web').addEventListener('click', () => {
  elements.error.hidden = true;
  elements.loading.hidden = false;
  try {
    if (state.currentUrl) elements.webview.loadURL(state.currentUrl);
    else elements.webview.loadURL('https://www.chess.com/');
  } catch {}
});
$('btn-fullscreen').addEventListener('click', async () => {
  try {
    const active = await api.window.toggleFullscreen();
    $('btn-fullscreen').textContent = active ? 'Vollbild beenden' : 'Vollbild';
  } catch {}
});
$('btn-sidebar').addEventListener('click', () => {
  settings = normalizeSettings({ ...settings, sidebarVisible: !settings.sidebarVisible });
  applySidebar();
  queueSave();
  renderAll();
});

$('btn-local-start').addEventListener('click', startLocalBoard);
$('btn-take-board').addEventListener('click', takeBoardVariation);
$('btn-sync-chesscom').addEventListener('click', syncFromChessCom);
$('btn-flip').addEventListener('click', () => {
  settings = normalizeSettings({ ...settings, boardFlipped: !settings.boardFlipped });
  queueSave();
  renderAll();
});
$('btn-load-fen').addEventListener('click', loadFenFromInput);
elements.fenInput.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') loadFenFromInput();
});

$('btn-training-new').addEventListener('click', () => startTrainingGame());
$('btn-training-reset').addEventListener('click', () => startTrainingGame());
$('btn-training-undo').addEventListener('click', undoTrainingMove);
$('btn-hint').addEventListener('click', () => showHint('Hinweis'));
$('btn-show-best').addEventListener('click', () => showHint('Bester Zug'));
$('btn-show-reply').addEventListener('click', showOpponentReply);
$('btn-play-best').addEventListener('click', playBestMove);

elements.pgnFile.addEventListener('change', async () => {
  const file = elements.pgnFile.files && elements.pgnFile.files[0];
  if (!file) return;
  try {
    const text = await file.text();
    elements.pgnText.value = text;
    showToast(`PGN geladen: ${file.name}`);
  } catch (error) {
    showToast(`Datei konnte nicht gelesen werden: ${error.message || error}`);
  }
});
$('btn-review-pgn').addEventListener('click', () => startPgnReview(elements.pgnText.value));

$('btn-load-opening').addEventListener('click', () => {
  const id = elements.openingSelect.value;
  const opening = openings.find((item) => item.id === id);
  if (!opening) {
    showToast('Bitte eine Eröffnung wählen.');
    return;
  }
  loadOpeningPosition(id, opening.moves.length);
});
$('btn-opening-prev').addEventListener('click', () => changeOpeningPly(-1));
$('btn-opening-next').addEventListener('click', () => changeOpeningPly(1));

// Prevent accidental page reload on file drop.
window.addEventListener('dragover', (event) => event.preventDefault());
window.addEventListener('drop', (event) => event.preventDefault());

// ---------------------------------------------------------------- init

async function init() {
  populateOpenings();
  setupSettingsControls();
  setupWebview();
  syncSettingsUI();
  applySidebar();
  applyPolicyState();
  renderAll();
  engine.currentSettings = settings;
  try {
    await engine.start(settings.engineProfile);
  } catch (error) {
    showToast(`Engine konnte nicht gestartet werden: ${error.message || error}`);
  }
  if (state.smokeTest) {
    setTimeout(runSmokeTest, 120);
  } else {
    setTimeout(() => probeNow(), 900);
  }
}

init().catch((error) => {
  console.error(error);
  if (state.smokeTest) {
    api.smokeResult({ ok: false, error: String(error.message || error) });
  } else {
    showToast(`Startfehler: ${error.message || error}`);
  }
});
