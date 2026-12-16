import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_SETTINGS,
  ENGINE_PROFILE_IDS,
  normalizeSettings,
  effectiveMoveTimeSeconds,
  qualityThresholds
} from '../renderer/js/settings.js';

test('default settings are valid and normalized', () => {
  const settings = normalizeSettings({});
  assert.equal(settings.engineProfile, DEFAULT_SETTINGS.engineProfile);
  assert.equal(settings.hashMB, 64);
  assert.equal(settings.topMoves, 3);
  assert.equal(settings.skillLevel, -1);
  assert.equal(settings.searchDepth, 0);
  assert.ok(ENGINE_PROFILE_IDS.includes(settings.engineProfile));
});

test('invalid values are clamped to allowed ranges', () => {
  const settings = normalizeSettings({
    searchDepth: 999,
    hashMB: 1,
    topMoves: 99,
    skillLevel: -9,
    engineElo: 9999,
    moveTimeSeconds: 0,
    randomMoveDelayMs: -20,
    engineProfile: 'unknown',
    trainingColor: 'green'
  });
  assert.equal(settings.searchDepth, 99);
  assert.equal(settings.hashMB, 16);
  assert.equal(settings.topMoves, 5);
  assert.equal(settings.skillLevel, -1);
  assert.equal(settings.engineElo, 3190);
  assert.equal(settings.moveTimeSeconds, 0.1);
  assert.equal(settings.randomMoveDelayMs, 0);
  assert.equal(settings.engineProfile, DEFAULT_SETTINGS.engineProfile);
  assert.equal(settings.trainingColor, 'white');
});

test('thresholds stay ordered inaccuracy < mistake < blunder', () => {
  const settings = normalizeSettings({
    inaccuracyThreshold: 400,
    mistakeThreshold: 100,
    blunderThreshold: 120
  });
  assert.ok(settings.inaccuracyThreshold < settings.mistakeThreshold);
  assert.ok(settings.mistakeThreshold < settings.blunderThreshold);
  const thresholds = qualityThresholds(settings);
  assert.equal(thresholds.inaccuracy, settings.inaccuracyThreshold);
  assert.equal(thresholds.mistake, settings.mistakeThreshold);
  assert.equal(thresholds.blunder, settings.blunderThreshold);
});

test('clock-based move time limits the base thinking time', () => {
  const base = normalizeSettings({ moveTimeSeconds: 4, clockBasedMoveTime: false });
  assert.equal(effectiveMoveTimeSeconds(base), 4);

  const fastClock = normalizeSettings({
    moveTimeSeconds: 4,
    clockBasedMoveTime: true,
    clockTimeSeconds: 30,
    clockIncrementSeconds: 0
  });
  assert.equal(effectiveMoveTimeSeconds(fastClock), 1);

  const slowClock = normalizeSettings({
    moveTimeSeconds: 2,
    clockBasedMoveTime: true,
    clockTimeSeconds: 600,
    clockIncrementSeconds: 5
  });
  assert.equal(effectiveMoveTimeSeconds(slowClock), 2);
});

test('booleans are normalized safely', () => {
  const settings = normalizeSettings({
    limitStrength: 'true',
    autoNewGame: 1,
    autoResignOnMate: 0,
    clockBasedMoveTime: 'false'
  });
  assert.equal(settings.limitStrength, true);
  assert.equal(settings.autoNewGame, true);
  assert.equal(settings.autoResignOnMate, false);
  assert.equal(settings.clockBasedMoveTime, false);
});
