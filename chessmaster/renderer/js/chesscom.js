import { Chess } from '../vendor/chess.js';

export const PAGE_MODES = Object.freeze({
  home: { label: 'Chess.com', badge: 'Chess.com' },
  live: { label: 'Live-Partie', badge: 'Live' },
  daily: { label: 'Tägliche Partie', badge: 'Täglich' },
  bot: { label: 'Bot-Partie', badge: 'Bot' },
  puzzle: { label: 'Rätsel & Training', badge: 'Rätsel' },
  analysis: { label: 'Analysebrett', badge: 'Analyse' },
  other: { label: 'Schachbrett', badge: 'Brett' },
  local: { label: 'Lokales Training', badge: 'Lokal' }
});

export function classifyChessComUrl(urlString) {
  let url;
  try {
    url = new URL(urlString || 'https://www.chess.com/');
  } catch {
    return 'other';
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return 'other';
  if (!(url.hostname === 'chess.com' || url.hostname.endsWith('.chess.com'))) return 'other';

  const path = url.pathname.toLowerCase();
  if (path.startsWith('/play/computer') || path.startsWith('/computer')) return 'bot';
  if (path.startsWith('/puzzles') || path.startsWith('/practice') ||
      path.startsWith('/lessons') || path.startsWith('/drills')) return 'puzzle';
  if (path.startsWith('/analysis') || path.startsWith('/explorer')) return 'analysis';
  if (path.startsWith('/game/live')) return 'live';
  if (path.startsWith('/game/daily')) return 'daily';
  if (path.startsWith('/game')) return 'live';
  if (path.startsWith('/play/online') || path === '/play' || path.startsWith('/live')) return 'live';
  if (path === '/' || path === '') return 'home';
  return 'other';
}

export function modePolicy(mode, isGameOver = false) {
  const meta = PAGE_MODES[mode] || PAGE_MODES.other;
  const lockedLiveGame = (mode === 'live' || mode === 'daily') && !isGameOver;
  if (lockedLiveGame) {
    return {
      allowed: false,
      mode,
      label: meta.label,
      badge: meta.badge,
      reason: 'Laufende Partie gegen einen Menschen: Engine-Hinweise, automatische Züge und Trainingshilfen sind deaktiviert. Nach Partieende ist die Analyse automatisch verfügbar.'
    };
  }
  return {
    allowed: true,
    mode,
    label: meta.label,
    badge: meta.badge,
    reason: null
  };
}

// This function is serialized and executed inside the Chess.com webview.
// It only reads what the page already displays.
export function probeChessComPage() {
  const PIECES = ['wp', 'wn', 'wb', 'wr', 'wq', 'wk', 'bp', 'bn', 'bb', 'br', 'bq', 'bk'];
  function boardElement() {
    return document.querySelector('chess-board.board') ||
      document.querySelector('wc-chess-board') ||
      document.querySelector('chess-board') ||
      document.querySelector('.board') ||
      document.querySelector('#board-single') ||
      document.querySelector("[class*='board-layout-chessboard']");
  }
  function isFlipped(board) {
    if (!board) return false;
    if ((board.className || '').indexOf('flipped') >= 0) return true;
    return Boolean(board.closest('.flipped'));
  }
  function pieceToken(el) {
    const list = el.classList;
    for (let i = 0; i < list.length; i++) {
      if (PIECES.indexOf(list[i]) >= 0) return list[i];
    }
    return '';
  }
  function squareFromClass(el) {
    const list = el.classList;
    for (let i = 0; i < list.length; i++) {
      const value = list[i];
      if (value.indexOf('square-') === 0 && value.length === 9) {
        const file = parseInt(value.charAt(7), 10) - 1;
        const rank = parseInt(value.charAt(8), 10) - 1;
        if (file >= 0 && file < 8 && rank >= 0 && rank < 8) return { file, rank };
      }
    }
    return null;
  }
  function readBoard() {
    const board = boardElement();
    if (!board) return null;
    const flipped = isFlipped(board);
    const nodes = board.querySelectorAll('.piece');
    if (!nodes || nodes.length < 2) return null;
    const rect = board.getBoundingClientRect();
    if (rect.width < 200 || rect.height < 200) return null;
    const grid = new Array(64).fill('.');
    let placed = 0;
    for (let i = 0; i < nodes.length; i++) {
      const el = nodes[i];
      const token = pieceToken(el);
      if (!token) continue;
      let target = squareFromClass(el);
      if (!target && rect.width > 0) {
        const box = el.getBoundingClientRect();
        const col = Math.floor(((box.left + box.width / 2) - rect.left) / (rect.width / 8));
        const row = Math.floor(((box.top + box.height / 2) - rect.top) / (rect.height / 8));
        if (col >= 0 && col < 8 && row >= 0 && row < 8) {
          target = { file: flipped ? 7 - col : col, rank: flipped ? row : 7 - row };
        }
      }
      if (!target) continue;
      const letter = token.charAt(0) === 'w' ? token.charAt(1).toUpperCase() : token.charAt(1);
      grid[(7 - target.rank) * 8 + target.file] = letter;
      placed += 1;
    }
    if (placed < 2) return null;
    const ranks = [];
    for (let r = 0; r < 8; r++) {
      let text = '';
      let empty = 0;
      for (let f = 0; f < 8; f++) {
        const cell = grid[r * 8 + f];
        if (cell === '.') {
          empty += 1;
        } else {
          if (empty > 0) { text += String(empty); empty = 0; }
          text += cell;
        }
      }
      if (empty > 0) text += String(empty);
      ranks.push(text);
    }
    return { placement: ranks.join('/'), flipped };
  }
  function moveContainer() {
    return document.querySelector('.vertical-move-list') ||
      document.querySelector('.play-controller-moves') ||
      document.querySelector("[class*='move-list']") ||
      document.querySelector('.move-list');
  }
  function cleanMove(raw) {
    let text = (raw || '').trim();
    text = text.split(String.fromCharCode(10)).join(' ');
    text = text.split(String.fromCharCode(9)).join(' ');
    while (text.length > 0) {
      const c = text.charAt(0);
      if (c >= '0' && c <= '9') { text = text.substring(1); continue; }
      if (c === '.' || c === ' ') { text = text.substring(1); continue; }
      break;
    }
    return text.trim();
  }
  function readMoves() {
    const container = moveContainer();
    if (!container) return [];
    const nodes = container.querySelectorAll('.node');
    const result = [];
    for (let i = 0; i < nodes.length; i++) {
      const sanEl = nodes[i].querySelector('.node-highlight-content') || nodes[i];
      const san = cleanMove(sanEl.textContent);
      if (san) result.push(san);
    }
    return result;
  }
  function readTurn() {
    const indicator = document.querySelector('.clock-player-turn') ||
      document.querySelector("[class*='clock-player-turn']");
    if (!indicator) return '';
    const holder = indicator.closest('.clock-component') || indicator.parentElement || indicator;
    const text = (holder.className || '') + ' ' + (indicator.className || '');
    const hasBlack = text.indexOf('black') >= 0;
    const hasWhite = text.indexOf('white') >= 0;
    if (hasBlack && !hasWhite) return 'b';
    if (hasWhite && !hasBlack) return 'w';
    return '';
  }
  function readGameOver() {
    const selectors = [
      '#game-over-modal',
      '.game-over-modal-content',
      "[data-test-element='game-over']",
      '.modal-game-over',
      '.game-over-header',
      "[class*='game-over']"
    ];
    for (let i = 0; i < selectors.length; i++) {
      const node = document.querySelector(selectors[i]);
      if (!node) continue;
      const style = window.getComputedStyle(node);
      if (style.display !== 'none' && style.visibility !== 'hidden' && node.getClientRects().length > 0) {
        return true;
      }
    }
    return false;
  }
  function readBoardID() {
    const holder = document.querySelector('[data-game-id]');
    if (holder) {
      const value = holder.getAttribute('data-game-id');
      if (value) return 'game:' + value;
    }
    const link = document.querySelector("a[href*='/game/']");
    if (link) return 'href:' + link.getAttribute('href');
    return 'url:' + location.host + location.pathname;
  }
  const board = readBoard();
  if (!board) {
    return {
      present: false,
      url: location.href,
      title: document.title,
      moves: readMoves(),
      isGameOver: readGameOver()
    };
  }
  return {
    present: true,
    placement: board.placement,
    sideToMove: readTurn(),
    moves: readMoves(),
    userColor: board.flipped ? 'b' : 'w',
    isGameOver: readGameOver(),
    boardID: readBoardID(),
    flipped: board.flipped,
    url: location.href,
    title: document.title
  };
}

export const PROBE_SOURCE = `(${probeChessComPage.toString()})()`;

export function placementString(fen) {
  return String(fen || '').split(' ')[0] || '';
}

function replayMoves(moves) {
  const chess = new Chess();
  const uciMoves = [];
  let lastMove = null;
  for (const san of moves) {
    let move = null;
    try {
      move = chess.move(san);
    } catch {
      move = null;
    }
    if (!move) break;
    uciMoves.push(move.lan);
    lastMove = { from: move.from, to: move.to, san: move.san };
  }
  return { chess, uciMoves, lastMove };
}

function inferCastlingRights(placement) {
  const pieceAt = (square) => {
    const file = square.charCodeAt(0) - 97;
    const rank = Number.parseInt(square[1], 10) - 1;
    const ranks = placement.split('/');
    if (ranks.length !== 8) return '';
    let currentRank = 7;
    for (const rankText of ranks) {
      let currentFile = 0;
      for (const char of rankText) {
        if (/\d/.test(char)) {
          currentFile += Number.parseInt(char, 10);
        } else {
          if (currentRank === rank && currentFile === file) return char;
          currentFile += 1;
        }
      }
      currentRank -= 1;
    }
    return '';
  };
  let rights = '';
  if (pieceAt('e1') === 'K') {
    if (pieceAt('h1') === 'R') rights += 'K';
    if (pieceAt('a1') === 'R') rights += 'Q';
  }
  if (pieceAt('e8') === 'k') {
    if (pieceAt('h8') === 'r') rights += 'k';
    if (pieceAt('a8') === 'r') rights += 'q';
  }
  return rights || '-';
}

export function validatePlacement(placement) {
  const issues = [];
  if (!placement || placement.split('/').length !== 8) {
    return { valid: false, issues: ['FEN nicht lesbar'] };
  }
  let whiteKings = 0;
  let blackKings = 0;
  let whitePawns = 0;
  let blackPawns = 0;
  let whitePieces = 0;
  let blackPieces = 0;
  const ranks = placement.split('/');
  let whiteKingSquare = null;
  let blackKingSquare = null;
  for (let rankIndex = 0; rankIndex < 8; rankIndex++) {
    const rank = 7 - rankIndex;
    let file = 0;
    for (const char of ranks[rankIndex]) {
      if (/\d/.test(char)) {
        file += Number.parseInt(char, 10);
      } else {
        if (file > 7) break;
        const isWhite = char === char.toUpperCase();
        if (isWhite) whitePieces += 1; else blackPieces += 1;
        const lower = char.toLowerCase();
        if (lower === 'k') {
          if (isWhite) { whiteKings += 1; whiteKingSquare = { file, rank }; }
          else { blackKings += 1; blackKingSquare = { file, rank }; }
        }
        if (lower === 'p') {
          if (rank === 0 || rank === 7) issues.push('Bauer auf der Grundreihe');
          if (isWhite) whitePawns += 1; else blackPawns += 1;
        }
        file += 1;
      }
    }
    if (file !== 8) issues.push('FEN nicht lesbar');
  }
  if (whiteKings !== 1 || blackKings !== 1) issues.push('König fehlt oder doppelt');
  if (whitePawns > 8 || blackPawns > 8 || whitePieces > 16 || blackPieces > 16) {
    issues.push('Unmögliche Figurenzahl');
  }
  if (whiteKingSquare && blackKingSquare &&
      Math.abs(whiteKingSquare.file - blackKingSquare.file) <= 1 &&
      Math.abs(whiteKingSquare.rank - blackKingSquare.rank) <= 1) {
    issues.push('Könige stehen nebeneinander');
  }
  return { valid: issues.length === 0, issues };
}

export function buildDetectedPosition(payload) {
  if (!payload || !payload.present || !payload.placement) return null;
  const placement = String(payload.placement).trim();
  const moves = Array.isArray(payload.moves) ? payload.moves : [];
  const payloadTurn = payload.sideToMove === 'b' ? 'b' : 'w';

  let exact = null;
  if (moves.length > 0) {
    const replayed = replayMoves(moves);
    if (replayed.uciMoves.length === moves.length &&
        placementString(replayed.chess.fen()) === placement) {
      const fen = replayed.chess.fen();
      const validation = validatePlacement(placement);
      exact = {
        valid: validation.valid,
        validityIssues: validation.issues,
        fen,
        placement,
        sideToMove: replayed.chess.turn(),
        moveList: moves.slice(),
        uciMoves: replayed.uciMoves,
        lastMove: replayed.lastMove,
        isGameOver: Boolean(payload.isGameOver) || replayed.chess.isGameOver(),
        boardID: payload.boardID || '',
        origin: 'history',
        confidence: { sideToMove: true, castling: true, enPassant: true, halfmove: true, ply: true, exact: true },
        confidenceNote: 'FEN vollständig verifiziert'
      };
    }
  }

  if (exact && exact.valid) return exact;

  const validation = validatePlacement(placement);
  if (!validation.valid) {
    return {
      valid: false,
      validityIssues: validation.issues,
      placement,
      origin: 'structure',
      confidenceNote: validation.issues.join(', ')
    };
  }

  const castling = inferCastlingRights(placement);
  let fen = `${placement} ${payloadTurn} ${castling} - 0 1`;
  let structuralValid = validation.valid;
  const issues = validation.issues.slice();
  try {
    const test = new Chess(fen);
    if (test.isGameOver() && !payload.isGameOver) {
      // Still a legal position; game over comes from checkmate/draw on the board.
    }
    // The side that just moved may not be in check.
    const opponentTurn = payloadTurn === 'w' ? 'b' : 'w';
    const opponentCheck = new Chess(`${placement} ${opponentTurn} ${castling} - 0 1`);
    if (opponentCheck.inCheck()) {
      structuralValid = false;
      issues.push('Gegner steht im Schach');
    }
  } catch {
    structuralValid = false;
    issues.push('FEN nicht lesbar');
  }
  if (!structuralValid) {
    return {
      valid: false,
      validityIssues: issues,
      placement,
      origin: 'structure',
      confidenceNote: issues.join(', ')
    };
  }

  const board = new Chess(fen);
  return {
    valid: true,
    validityIssues: [],
    fen,
    placement,
    sideToMove: payloadTurn,
    moveList: moves.slice(),
    uciMoves: [],
    lastMove: null,
    isGameOver: Boolean(payload.isGameOver) || board.isGameOver(),
    boardID: payload.boardID || '',
    origin: 'structure',
    confidence: { sideToMove: payload.sideToMove === 'w' || payload.sideToMove === 'b', castling: false, enPassant: false, halfmove: false, ply: false, exact: false },
    confidenceNote: 'Geschätzt: Rochaderechte, En-passant-Feld, Halbzugzähler, Zugnummer'
  };
}
