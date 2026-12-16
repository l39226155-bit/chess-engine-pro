import { Chess } from '../vendor/chess.js';
import { effectiveMoveTimeSeconds } from './settings.js';

export function parseInfoLine(line) {
  if (typeof line !== 'string' || !line.startsWith('info ')) return null;
  const tokens = line.trim().split(/\s+/);
  const info = {
    depth: null,
    seldepth: null,
    multipv: 1,
    nodes: null,
    nps: null,
    hashfull: null,
    time: null,
    currmove: null,
    score: null,
    pv: []
  };

  let index = 1;
  while (index < tokens.length) {
    const token = tokens[index];
    switch (token) {
      case 'depth':
        info.depth = Number.parseInt(tokens[index + 1], 10);
        index += 2;
        break;
      case 'seldepth':
        info.seldepth = Number.parseInt(tokens[index + 1], 10);
        index += 2;
        break;
      case 'multipv':
        info.multipv = Number.parseInt(tokens[index + 1], 10) || 1;
        index += 2;
        break;
      case 'nodes':
        info.nodes = Number.parseInt(tokens[index + 1], 10);
        index += 2;
        break;
      case 'nps':
        info.nps = Number.parseInt(tokens[index + 1], 10);
        index += 2;
        break;
      case 'hashfull':
        info.hashfull = Number.parseInt(tokens[index + 1], 10);
        index += 2;
        break;
      case 'time':
        info.time = Number.parseInt(tokens[index + 1], 10);
        index += 2;
        break;
      case 'currmove':
        info.currmove = tokens[index + 1];
        index += 2;
        break;
      case 'score': {
        const kind = tokens[index + 1];
        const value = Number.parseInt(tokens[index + 2], 10);
        if ((kind === 'cp' || kind === 'mate') && Number.isFinite(value)) {
          info.score = { type: kind, value };
        }
        index += 3;
        if (tokens[index] === 'lowerbound' || tokens[index] === 'upperbound') index += 1;
        break;
      }
      case 'pv':
        info.pv = tokens.slice(index + 1);
        index = tokens.length;
        break;
      case 'string':
        return null;
      case 'wdl':
        index += 4;
        break;
      case 'ebf':
      case 'tbhits':
      case 'currmovenumber':
      case 'refutation':
      case 'currline':
        index += 2;
        break;
      default:
        index += 1;
        break;
    }
  }
  return info;
}

export function parseBestMove(line) {
  if (typeof line !== 'string' || !line.startsWith('bestmove')) return null;
  const parts = line.trim().split(/\s+/);
  const best = parts[1] && parts[1] !== '(none)' ? parts[1] : null;
  const ponder = parts[3] && parts[3] !== '(none)' ? parts[3] : null;
  return { best, ponder };
}

export function toWhiteScore(score, turn) {
  if (!score) return null;
  const sign = turn === 'b' ? -1 : 1;
  return {
    type: score.type,
    value: score.type === 'mate' ? score.value * sign : score.value * sign
  };
}

export function whiteScoreToCentipawns(score) {
  if (!score) return 0;
  if (score.type === 'mate') {
    const moves = score.value;
    if (moves === 0) return 0;
    const magnitude = 100000 - Math.abs(moves) * 100;
    return moves > 0 ? magnitude : -magnitude;
  }
  return score.value;
}

export function formatScore(score) {
  if (!score) return '0.00';
  if (score.type === 'mate') {
    if (score.value === 0) return '#';
    return `${score.value > 0 ? 'M' : '-M'}${Math.abs(score.value)}`;
  }
  const pawns = score.value / 100;
  const sign = pawns > 0 ? '+' : '';
  return `${sign}${pawns.toFixed(2)}`;
}

export function scoreToWinProbability(whiteScore) {
  if (!whiteScore) return 0.5;
  if (whiteScore.type === 'mate') return whiteScore.value > 0 ? 0.995 : 0.005;
  const cp = Math.max(-2000, Math.min(2000, whiteScore.value));
  return 1 / (1 + Math.exp(-cp / 400));
}

export function uciToSan(fen, uci) {
  if (!uci || uci.length < 4) return '';
  try {
    const chess = new Chess(fen);
    const move = chess.move({
      from: uci.slice(0, 2),
      to: uci.slice(2, 4),
      promotion: uci.length > 4 ? uci[4].toLowerCase() : undefined
    });
    return move ? move.san : '';
  } catch {
    return '';
  }
}

export function pvToSan(fen, pv) {
  if (!Array.isArray(pv) || pv.length === 0) return { san: [], finalFen: fen };
  const chess = new Chess(fen);
  const san = [];
  for (const uci of pv) {
    if (!uci || uci.length < 4) break;
    try {
      const move = chess.move({
        from: uci.slice(0, 2),
        to: uci.slice(2, 4),
        promotion: uci.length > 4 ? uci[4].toLowerCase() : undefined
      });
      if (!move) break;
      san.push(move.san);
    } catch {
      break;
    }
  }
  return { san, finalFen: chess.fen() };
}

export function buildGoCommand(settings) {
  const depth = Number(settings.searchDepth) || 0;
  if (depth > 0) {
    return `go depth ${Math.min(99, Math.max(1, Math.round(depth)))}`;
  }
  const milliseconds = Math.max(100, Math.round(effectiveMoveTimeSeconds(settings) * 1000));
  return `go movetime ${milliseconds}`;
}

export function optionCommands(settings) {
  const commands = [
    `setoption name Hash value ${settings.hashMB}`,
    `setoption name MultiPV value ${settings.topMoves}`,
    `setoption name UCI_LimitStrength value ${settings.limitStrength ? 'true' : 'false'}`
  ];
  if (settings.limitStrength) {
    commands.push(`setoption name UCI_Elo value ${settings.engineElo}`);
    const skill = settings.skillLevel >= 0 ? settings.skillLevel : 20;
    commands.push(`setoption name Skill Level value ${skill}`);
  } else {
    commands.push('setoption name Skill Level value 20');
  }
  return commands;
}
