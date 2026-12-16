import test from 'node:test';
import assert from 'node:assert/strict';
import {
  QUALITY_LABELS,
  classifyLoss,
  explainMove,
  moveLossForMover
} from '../renderer/js/moveQuality.js';
import { whiteScoreToCentipawns } from '../renderer/js/uciParser.js';

const thresholds = { inaccuracy: 50, mistake: 100, blunder: 250 };

test('classifyLoss maps centipawn loss to quality categories', () => {
  assert.equal(classifyLoss(0, thresholds), 'best');
  assert.equal(classifyLoss(10, thresholds), 'best');
  assert.equal(classifyLoss(11, thresholds), 'good');
  assert.equal(classifyLoss(49, thresholds), 'good');
  assert.equal(classifyLoss(50, thresholds), 'inaccuracy');
  assert.equal(classifyLoss(99, thresholds), 'inaccuracy');
  assert.equal(classifyLoss(100, thresholds), 'mistake');
  assert.equal(classifyLoss(249, thresholds), 'mistake');
  assert.equal(classifyLoss(250, thresholds), 'blunder');
  assert.equal(classifyLoss(900, thresholds), 'blunder');
  assert.equal(classifyLoss(-100, thresholds), 'best');
});

test('thresholds are configurable', () => {
  const custom = { inaccuracy: 20, mistake: 60, blunder: 120 };
  assert.equal(classifyLoss(25, custom), 'inaccuracy');
  assert.equal(classifyLoss(70, custom), 'mistake');
  assert.equal(classifyLoss(130, custom), 'blunder');
});

test('explainMove gives a meaningful reason and suggestion', () => {
  assert.match(explainMove({ san: 'Nf3', bestSan: 'e4', loss: 0, quality: 'best', playedIsEngineBest: true }), /beste Zug/);
  const inaccuracy = explainMove({ san: 'Nh3', bestSan: 'e4', loss: 60, quality: 'inaccuracy', playedIsEngineBest: false });
  assert.match(inaccuracy, /Ungenauigkeit/);
  assert.match(inaccuracy, /0\.60/);
  assert.match(inaccuracy, /e4/);
  const blunder = explainMove({ san: 'Qh5', bestSan: 'Nf3', loss: 420, quality: 'blunder', playedIsEngineBest: false });
  assert.match(blunder, /grober Fehler/);
  assert.match(blunder, /4\.20/);
  assert.match(blunder, /Nf3/);
  assert.equal(QUALITY_LABELS.blunder, 'Grober Fehler');
});

test('moveLossForMover always measures the mover perspective', () => {
  const beforeWhite = { type: 'cp', value: 20 };
  const afterWhite = { type: 'cp', value: -80 };
  assert.equal(
    moveLossForMover({
      beforeWhiteScore: beforeWhite,
      afterWhiteScore: afterWhite,
      moverColor: 'w',
      whiteScoreToCentipawns
    }),
    100
  );
  assert.equal(
    moveLossForMover({
      beforeWhiteScore: beforeWhite,
      afterWhiteScore: afterWhite,
      moverColor: 'b',
      whiteScoreToCentipawns
    }),
    0
  );
  assert.equal(
    moveLossForMover({
      beforeWhiteScore: afterWhite,
      afterWhiteScore: beforeWhite,
      moverColor: 'b',
      whiteScoreToCentipawns
    }),
    100
  );
});

test('mate score losses are treated as blunders', () => {
  const loss = moveLossForMover({
    beforeWhiteScore: { type: 'mate', value: 3 },
    afterWhiteScore: { type: 'mate', value: -2 },
    moverColor: 'w',
    whiteScoreToCentipawns
  });
  assert.ok(loss > 90000);
  assert.equal(classifyLoss(loss, thresholds), 'blunder');
});
