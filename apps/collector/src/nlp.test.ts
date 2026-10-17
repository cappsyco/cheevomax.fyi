import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classifyAchievement } from '../../../packages/shared/src/scoring/nlp';

test('nlp: neutral when nothing matches', () => {
  const r = classifyAchievement('Something Happened', 'A thing occurred.');
  assert.equal(r.prior, 0.5);
  assert.deepEqual(r.flags, []);
  assert.equal(r.hasDescription, true);
});

test('nlp: hard-mode wording raises the prior', () => {
  const r = classifyAchievement('Nightmare', 'Complete the game on Nightmare difficulty.');
  assert.ok(r.prior > 0.5);
  assert.ok(r.flags.includes('hard_mode'));
});

test('nlp: speedrun constraint detected', () => {
  const r = classifyAchievement('Speed Demon', 'Beat the game in under 3 hours.');
  assert.ok(r.flags.includes('speed_constraint'));
  assert.ok(r.prior > 0.5);
});

test('nlp: no-death detected', () => {
  const r = classifyAchievement('Untouchable', 'Finish the game without dying.');
  assert.ok(r.flags.includes('no_death'));
});

test('nlp: exhaustive collection detected', () => {
  const r = classifyAchievement('Hoarder', 'Collect all 200 hidden items.');
  assert.ok(r.flags.includes('exhaustive'));
});

test('nlp: online requirement detected', () => {
  const r = classifyAchievement('Team Player', 'Win a ranked matchmaking game.');
  assert.ok(r.flags.includes('online_required'));
});

test('nlp: progression wording lowers the prior', () => {
  const r = classifyAchievement('Welcome', 'Complete the tutorial.');
  assert.ok(r.prior < 0.5);
  assert.ok(r.flags.includes('progression'));
});

test('nlp: participation wording lowers the prior', () => {
  const r = classifyAchievement('First Steps', 'Launch the game for the first time.');
  assert.ok(r.prior < 0.5);
});

test('nlp: prior is clamped to [0,1]', () => {
  const hard = classifyAchievement(
    'Insane',
    'Beat the game on nightmare, hardcore, without dying, in under 1 hour, collect all 100 items, no-hit, speedrun, ranked.',
  );
  assert.ok(hard.prior <= 1 && hard.prior >= 0);
  const easy = classifyAchievement(
    'Easy',
    'Complete the tutorial, prologue, first mission, and launch the game.',
  );
  assert.ok(easy.prior <= 1 && easy.prior >= 0);
});

test('nlp: hidden achievement (no description) is name-only', () => {
  const r = classifyAchievement('Secret', null);
  assert.equal(r.hasDescription, false);
  assert.equal(r.prior, 0.5);
});
