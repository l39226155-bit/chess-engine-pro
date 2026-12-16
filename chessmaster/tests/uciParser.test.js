import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeSettings } from '../renderer/js/settings.js';
import {
  parseInfoLine,
  parseBestMove,
  toWhiteScore,
  whiteScoreToCentipawns,
  formatScore,
  scoreToWinProbability,
  uciToSan,
  pvToSan,
  buildGoCommand,
  optionCommands
} from '../renderer/js/uciParser.js';

const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

test('parseInfoLine reads depth, multipv, score, pv and counters', () => {
  const info = parseInfoLine(
    'info depth 20 seldepth 25 multipv 2 score cp -35 nodes 123456 nps 654321 hashfull 321 tbhits 0 time 250 pv e2e4 e7e5 g1f3'
  );
  assert.equal(info.depth, 20);
  assert.equal(info.seldepth, 25);
  assert.equal(info.multipv, 2);
  assert.deepEqual(info.score, { type: 'cp', value: -35 });
  assert.equal(info.nodes, 123456);
  assert.equal(info.nps, 654321);
  assert.equal(info.hashfull, 321);
  assert.equal(info.time, 250);
  assert.deepEqual(info.pv, ['e2e4', 'e7e5', 'g1f3']);
});

test('parseInfoLine handles mate score and ignores string lines', () => {
  const mate = parseInfoLine('info depth 12 score mate -3 nodes 500 nps 1000 time 100 pv h7h8q');
  assert.deepEqual(mate.score, { type: 'mate', value: -3 });
  assert.equal(parseInfoLine('info string NNUE evaluation using nn-abc.nnue'), null);
  assert.equal(parseInfoLine('bestmove e2e4'), null);
});

test('parseInfoLine handles bounds and non-pv info lines', () => {
  const bound = parseInfoLine('info depth 8 score cp 50 upperbound nodes 100 nps 1000 time 10');
  assert.deepEqual(bound.score, { type: 'cp', value: 50 });
  assert.equal(bound.pv.length, 0);
  const current = parseInfoLine('info depth 9 currmove d2d4 currmovenumber 1 nodes 1000 nps 4000 time 20');
  assert.equal(current.currmove, 'd2d4');
  assert.equal(current.score, null);
});

test('parseBestMove reads best move and ponder move', () => {
  assert.deepEqual(parseBestMove('bestmove e2e4 ponder e7e5'), { best: 'e2e4', ponder: 'e7e5' });
  assert.deepEqual(parseBestMove('bestmove (none)'), { best: null, ponder: null });
  assert.equal(parseBestMove('info depth 1'), null);
});

test('score helpers convert perspective and format output', () => {
  assert.deepEqual(toWhiteScore({ type: 'cp', value: 50 }, 'w'), { type: 'cp', value: 50 });
  assert.deepEqual(toWhiteScore({ type: 'cp', value: 50 }, 'b'), { type: 'cp', value: -50 });
  assert.deepEqual(toWhiteScore({ type: 'mate', value: 2 }, 'b'), { type: 'mate', value: -2 });
  assert.equal(formatScore({ type: 'cp', value: 125 }), '+1.25');
  assert.equal(formatScore({ type: 'cp', value: -40 }), '-0.40');
  assert.equal(formatScore({ type: 'mate', value: 3 }), 'M3');
  assert.equal(formatScore({ type: 'mate', value: -2 }), '-M2');
  assert.equal(formatScore(null), '0.00');
  assert.ok(scoreToWinProbability({ type: 'cp', value: 400 }) > 0.7);
  assert.ok(scoreToWinProbability({ type: 'cp', value: -400 }) < 0.3);
  assert.equal(scoreToWinProbability({ type: 'mate', value: 1 }), 0.995);
  assert.equal(whiteScoreToCentipawns({ type: 'cp', value: -25 }), -25);
  assert.ok(whiteScoreToCentipawns({ type: 'mate', value: 2 }) > 90000);
  assert.ok(whiteScoreToCentipawns({ type: 'mate', value: -2 }) < -90000);
});

test('UCI moves convert to SAN and PVs replay legally', () => {
  assert.equal(uciToSan(START_FEN, 'e2e4'), 'e4');
  assert.equal(uciToSan(START_FEN, 'g1f3'), 'Nf3');
  assert.equal(uciToSan(START_FEN, 'e2e5'), '');
  const pv = pvToSan(START_FEN, ['e2e4', 'e7e5', 'g1f3', 'b8c6']);
  assert.deepEqual(pv.san, ['e4', 'e5', 'Nf3', 'Nc6']);
  assert.ok(pv.finalFen.startsWith('r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w'));
});

test('buildGoCommand uses depth or effective move time', () => {
  const depthSettings = normalizeSettings({ searchDepth: 18, moveTimeSeconds: 2 });
  assert.equal(buildGoCommand(depthSettings), 'go depth 18');
  const depthClamped = normalizeSettings({ searchDepth: 500 });
  assert.equal(buildGoCommand(depthClamped), 'go depth 99');

  const timeSettings = normalizeSettings({ searchDepth: 0, moveTimeSeconds: 1.5 });
  assert.equal(buildGoCommand(timeSettings), 'go movetime 1500');

  const clockSettings = normalizeSettings({
    searchDepth: 0,
    moveTimeSeconds: 5,
    clockBasedMoveTime: true,
    clockTimeSeconds: 30,
    clockIncrementSeconds: 0
  });
  assert.equal(buildGoCommand(clockSettings), 'go movetime 1000');
});

test('optionCommands configure hash, multipv, limit strength, elo and skill', () => {
  const full = normalizeSettings({ hashMB: 128, topMoves: 4, limitStrength: false, skillLevel: 10 });
  const fullCommands = optionCommands(full);
  assert.ok(fullCommands.includes('setoption name Hash value 128'));
  assert.ok(fullCommands.includes('setoption name MultiPV value 4'));
  assert.ok(fullCommands.includes('setoption name UCI_LimitStrength value false'));
  assert.ok(fullCommands.includes('setoption name Skill Level value 20'));
  assert.ok(!fullCommands.some((cmd) => cmd.startsWith('setoption name UCI_Elo')));

  const limited = normalizeSettings({ limitStrength: true, engineElo: 1800, skillLevel: 5 });
  const limitedCommands = optionCommands(limited);
  assert.ok(limitedCommands.includes('setoption name UCI_LimitStrength value true'));
  assert.ok(limitedCommands.includes('setoption name UCI_Elo value 1800'));
  assert.ok(limitedCommands.includes('setoption name Skill Level value 5'));

  const disabledSkill = normalizeSettings({ limitStrength: true, engineElo: 1600, skillLevel: -1 });
  assert.ok(optionCommands(disabledSkill).includes('setoption name Skill Level value 20'));
});
