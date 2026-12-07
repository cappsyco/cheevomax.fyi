import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chunk, mapWithConcurrency, needsRecheck } from './sync';

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 11, 7);

test('needsRecheck: a game with no progress row is always checked', () => {
  assert.equal(needsRecheck(undefined, 120, NOW), true);
});

test('needsRecheck: a playtime change triggers a check', () => {
  const progress = { playtimeMinutes: 120, lastSynced: NOW - DAY };
  assert.equal(needsRecheck(progress, 121, NOW), true);
});

test('needsRecheck: unchanged playtime and a recent check is skipped', () => {
  const progress = { playtimeMinutes: 120, lastSynced: NOW - DAY };
  assert.equal(needsRecheck(progress, 120, NOW), false);
});

test('needsRecheck: unchanged playtime is re-checked after 7 days', () => {
  const progress = { playtimeMinutes: 120, lastSynced: NOW - 8 * DAY };
  assert.equal(needsRecheck(progress, 120, NOW), true);
});

test('needsRecheck: a missing lastSynced or playtime is treated as changed', () => {
  assert.equal(needsRecheck({ playtimeMinutes: null, lastSynced: NOW }, 0, NOW), true);
  assert.equal(needsRecheck({ playtimeMinutes: 0, lastSynced: null }, 0, NOW), true);
});

test('chunk splits into fixed-size pieces, keeping the remainder last', () => {
  assert.deepEqual(chunk([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
  assert.deepEqual(chunk([], 500), []);
});

test('mapWithConcurrency preserves input order', async () => {
  const out = await mapWithConcurrency([30, 10, 20], 2, async (ms) => {
    await new Promise((resolve) => setTimeout(resolve, ms));
    return ms * 2;
  });
  assert.deepEqual(out, [60, 20, 40]);
});

test('mapWithConcurrency never exceeds the concurrency limit', async () => {
  let active = 0;
  let peak = 0;
  await mapWithConcurrency(
    Array.from({ length: 12 }, (_, i) => i),
    4,
    async () => {
      active += 1;
      peak = Math.max(peak, active);
      await new Promise((resolve) => setTimeout(resolve, 5));
      active -= 1;
    },
  );
  assert.equal(peak, 4);
});

test('mapWithConcurrency handles an empty list', async () => {
  assert.deepEqual(await mapWithConcurrency([], 4, async (x: number) => x), []);
});
