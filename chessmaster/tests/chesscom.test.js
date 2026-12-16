import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PAGE_MODES,
  classifyChessComUrl,
  modePolicy,
  validatePlacement,
  buildDetectedPosition,
  placementString
} from '../renderer/js/chesscom.js';
import { findOpening } from '../renderer/js/openings.js';

test('Chess.com URLs map to the right game modes', () => {
  assert.equal(classifyChessComUrl('https://www.chess.com/'), 'home');
  assert.equal(classifyChessComUrl('https://www.chess.com/game/live/123456'), 'live');
  assert.equal(classifyChessComUrl('https://www.chess.com/game/daily/98765'), 'daily');
  assert.equal(classifyChessComUrl('https://www.chess.com/play/computer'), 'bot');
  assert.equal(classifyChessComUrl('https://www.chess.com/play/computer?engine=1'), 'bot');
  assert.equal(classifyChessComUrl('https://www.chess.com/puzzles/rated'), 'puzzle');
  assert.equal(classifyChessComUrl('https://www.chess.com/analysis'), 'analysis');
  assert.equal(classifyChessComUrl('https://www.chess.com/analysis?tab=analysis'), 'analysis');
  assert.equal(classifyChessComUrl('https://www.chess.com/play/online'), 'live');
  assert.equal(classifyChessComUrl('https://www.chess.com/lessons'), 'puzzle');
  assert.equal(classifyChessComUrl('https://example.com/game/live/1'), 'other');
  assert.equal(classifyChessComUrl('not a url'), 'other');
});

test('fair-play policy blocks running live and daily games only', () => {
  for (const mode of ['live', 'daily']) {
    const running = modePolicy(mode, false);
    assert.equal(running.allowed, false);
    assert.match(running.reason, /deaktiviert/);
    const finished = modePolicy(mode, true);
    assert.equal(finished.allowed, true);
    assert.equal(finished.reason, null);
  }
  for (const mode of ['home', 'bot', 'puzzle', 'analysis', 'other', 'local']) {
    assert.equal(modePolicy(mode, false).allowed, true, `mode ${mode} should be allowed`);
  }
  assert.ok(PAGE_MODES.live.badge);
  assert.ok(PAGE_MODES.analysis.label);
});

test('detected position from browser moves is fully verified', () => {
  const payload = {
    present: true,
    placement: 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR',
    sideToMove: 'b',
    moves: ['e4'],
    isGameOver: false,
    boardID: 'game:1',
    url: 'https://www.chess.com/analysis'
  };
  const detected = buildDetectedPosition(payload);
  assert.ok(detected);
  assert.equal(detected.valid, true);
  assert.equal(detected.origin, 'history');
  assert.equal(detected.fen, 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1');
  assert.equal(detected.sideToMove, 'b');
  assert.deepEqual(detected.lastMove, { from: 'e2', to: 'e4', san: 'e4' });
  assert.equal(detected.confidence.exact, true);
  assert.equal(detected.isGameOver, false);
});

test('detected position falls back to structural FEN when moves are missing', () => {
  const placement = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR';
  const detected = buildDetectedPosition({
    present: true,
    placement,
    sideToMove: 'b',
    moves: [],
    isGameOver: false,
    boardID: 'board',
    url: 'https://www.chess.com/analysis'
  });
  assert.ok(detected);
  assert.equal(detected.valid, true);
  assert.equal(detected.origin, 'structure');
  assert.equal(placementString(detected.fen), placement);
  assert.equal(detected.sideToMove, 'b');
  assert.equal(detected.confidence.exact, false);
  assert.match(detected.confidenceNote, /Geschätzt/);
});

test('illegal or mismatching move lists fall back to structure', () => {
  const placement = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR';
  const detected = buildDetectedPosition({
    present: true,
    placement,
    sideToMove: 'b',
    moves: ['e4', 'e5', 'Qh5', 'Nc6', 'Qxf7'],
    isGameOver: false,
    boardID: 'board',
    url: 'https://www.chess.com/analysis'
  });
  assert.ok(detected);
  assert.equal(detected.origin, 'structure');
  assert.equal(detected.valid, true);
  assert.equal(placementString(detected.fen), placement);
});

test('invalid board placements are rejected', () => {
  assert.equal(buildDetectedPosition({ present: false }), null);
  assert.equal(buildDetectedPosition({ present: true, placement: '' }), null);
  const empty = validatePlacement('8/8/8/8/8/8/8/8');
  assert.equal(empty.valid, false);
  assert.ok(empty.issues.some((issue) => /König/.test(issue)));
  const badCount = validatePlacement('kkkkkkkk/8/8/8/8/8/8/KKKKKKKK');
  assert.equal(badCount.valid, false);
  const invalid = buildDetectedPosition({
    present: true,
    placement: '8/8/8/8/8/8/8/8',
    sideToMove: 'w',
    moves: [],
    url: 'https://www.chess.com/analysis'
  });
  assert.ok(invalid);
  assert.equal(invalid.valid, false);
});

test('opening lookup finds the deepest matching line and next move', () => {
  const openings = [
    { id: 'italian', name: 'Italian Game', eco: 'C50', moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4'] },
    { id: 'ruy', name: 'Ruy Lopez', eco: 'C65', moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5'] }
  ];
  const found = findOpening(['e4', 'e5', 'Nf3', 'Nc6'], openings);
  assert.ok(found);
  assert.equal(found.matched, 4);
  assert.equal(found.nextMove, 'Bc4');
  assert.equal(found.opening.id, 'italian');
  const none = findOpening(['d4'], openings);
  assert.equal(none, null);
  assert.equal(findOpening([], openings), null);
});
