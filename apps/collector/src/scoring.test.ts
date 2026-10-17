import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeConditionalRarity,
  computeConfidence,
  computeCorpusDifficultyScores,
  isQuickWin,
  tierForScore,
} from '../../../packages/shared/src/scoring/scoring';

test('corpus difficulty: hardest scores near 100, easiest near 0', () => {
  const scores = computeCorpusDifficultyScores([
    { key: 'a', globalPct: 0 },
    { key: 'b', globalPct: 10 },
    { key: 'c', globalPct: 50 },
    { key: 'd', globalPct: 100 },
  ]);
  assert.equal(scores.get('d'), 0);
  assert.equal(scores.get('a'), 100);
  assert.ok(scores.get('b')! > scores.get('c')!);
});

test('corpus difficulty: monotonic in global_pct', () => {
  const scores = computeCorpusDifficultyScores([
    { key: 'a', globalPct: 1 },
    { key: 'b', globalPct: 2 },
    { key: 'c', globalPct: 3 },
    { key: 'd', globalPct: 4 },
    { key: 'e', globalPct: 5 },
  ]);
  const ordered = ['e', 'd', 'c', 'b', 'a'].map((k) => scores.get(k)!);
  for (let i = 1; i < ordered.length; i++) {
    assert.ok(ordered[i]! >= ordered[i - 1]!);
  }
});

test('corpus difficulty: ties share the average rank', () => {
  const scores = computeCorpusDifficultyScores([
    { key: 'a', globalPct: 0 },
    { key: 'b', globalPct: 0 },
    { key: 'c', globalPct: 0 },
    { key: 'd', globalPct: 100 },
  ]);
  assert.equal(scores.get('a'), scores.get('b'));
  assert.equal(scores.get('b'), scores.get('c'));
  assert.ok(scores.get('a')! > scores.get('d')!);
});

test('corpus difficulty: single achievement is neutral', () => {
  const scores = computeCorpusDifficultyScores([{ key: 'only', globalPct: 42 }]);
  assert.equal(scores.get('only'), 50);
});

test('corpus difficulty: empty corpus', () => {
  assert.equal(computeCorpusDifficultyScores([]).size, 0);
});

test('tiers: band boundaries', () => {
  assert.equal(tierForScore(0), 'Bronze');
  assert.equal(tierForScore(39.99), 'Bronze');
  assert.equal(tierForScore(40), 'Silver');
  assert.equal(tierForScore(69.99), 'Silver');
  assert.equal(tierForScore(70), 'Gold');
  assert.equal(tierForScore(89.99), 'Gold');
  assert.equal(tierForScore(90), 'Diamond');
  assert.equal(tierForScore(100), 'Diamond');
});

test('tiers: clamps out-of-range scores', () => {
  assert.equal(tierForScore(-10), 'Bronze');
  assert.equal(tierForScore(1000), 'Diamond');
});

test('conditional rarity: normalises against the in-game max', () => {
  const result = computeConditionalRarity([
    { apiName: 'rare', pct: 1 },
    { apiName: 'common', pct: 50 },
  ]);
  const rare = result.find((r) => r.apiName === 'rare')!;
  const common = result.find((r) => r.apiName === 'common')!;
  assert.equal(common.conditionalRarity, 1);
  assert.equal(rare.conditionalRarity, 0.02);
  assert.equal(rare.gate, 50);
});

test('conditional rarity: degenerate gate', () => {
  const result = computeConditionalRarity([{ apiName: 'a', pct: 0 }]);
  assert.equal(result[0]!.conditionalRarity, 0);
  assert.equal(result[0]!.gate, 0);
});

test('confidence: order and owner scaling', () => {
  assert.ok(computeConfidence(0) < computeConfidence(1));
  assert.ok(computeConfidence(1) < computeConfidence(50));
  // same percentage, smaller owner base => less confidence
  assert.ok(computeConfidence(3, 100) < computeConfidence(3, 100_000));
  // unknown owner base is discounted versus a large one
  assert.ok(computeConfidence(3) <= computeConfidence(3, 1_000_000));
});

test('quick win: easy, common, no hard wording', () => {
  assert.equal(
    isQuickWin({ finalDifficulty: 10, nlpPrior: 0.5, conditionalRarity: 0.9 }),
    true,
  );
});

test('quick win: rejected above Bronze tier', () => {
  assert.equal(
    isQuickWin({ finalDifficulty: 55, nlpPrior: 0.5, conditionalRarity: 0.9 }),
    false,
  );
});

test('quick win: rejected when NLP prior signals difficulty', () => {
  assert.equal(
    isQuickWin({ finalDifficulty: 10, nlpPrior: 0.8, conditionalRarity: 0.9 }),
    false,
  );
});

test('quick win: rejected when not common (low conditional rarity)', () => {
  assert.equal(
    isQuickWin({ finalDifficulty: 10, nlpPrior: 0.5, conditionalRarity: 0.2 }),
    false,
  );
});

test('quick win: rejected when unobtainable', () => {
  assert.equal(
    isQuickWin({ finalDifficulty: 10, nlpPrior: 0.5, conditionalRarity: 0.9, unobtainable: true }),
    false,
  );
});
