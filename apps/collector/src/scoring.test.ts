import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeConditionalRarity,
  computeConfidence,
  computeCorpusDifficultyScores,
  estimateGameDeflation,
  isQuickWin,
  medianLogPct,
  reanchorPct,
  tierForScore,
  REANCHOR_MIN_FACTOR,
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

test('medianLogPct: median of log percentages, zeros smoothed', () => {
  // smoothing: log10(pct + 0.5); median of two values is their mean
  const expected = (Math.log10(10.5) + Math.log10(100.5)) / 2;
  assert.ok(Math.abs(medianLogPct([10, 100]) - expected) < 1e-9);
  // 0.0 percentages are smoothed, not -Infinity
  assert.ok(Number.isFinite(medianLogPct([0, 0, 5])));
});

test('re-anchor: game matching corpus typical is left alone', () => {
  const pcts = [80, 60, 45, 30, 20];
  assert.equal(estimateGameDeflation(pcts, medianLogPct(pcts)), 1);
});

test('re-anchor: deflated game gets a bounded uplift factor', () => {
  const typical = medianLogPct([80, 60, 45, 30, 20]);
  const d = estimateGameDeflation([17.3, 5.9, 3.6, 3.5, 3.4, 3.3, 2.7, 2.4, 1.9, 1.7], typical);
  assert.ok(d < 1, `expected deflation < 1, got ${d}`);
  assert.ok(d >= REANCHOR_MIN_FACTOR, `expected floor ${REANCHOR_MIN_FACTOR}, got ${d}`);
});

test('re-anchor: games above typical are never penalised', () => {
  const typical = medianLogPct([20, 10, 5]);
  assert.equal(estimateGameDeflation([95, 90, 85, 80, 70], typical), 1);
});

test('re-anchor: fewer than 3 achievements is too noisy to judge', () => {
  const typical = medianLogPct([80, 60, 45, 30, 20]);
  assert.equal(estimateGameDeflation([1], typical), 1);
  assert.equal(estimateGameDeflation([1, 2], typical), 1);
});

test('re-anchor: reanchorPct uplifts and caps at 100', () => {
  assert.equal(reanchorPct(10, 0.5), 20);
  assert.equal(reanchorPct(10, 1), 10);
  assert.equal(reanchorPct(80, 0.5), 100);
});

test('re-anchor: Gone Home moves down while VVVVVV shape survives (fixture pair)', () => {
  // Three "typical" games anchor the corpus; the two real games below sit far
  // below their medians, as in the live corpus.
  const corpus: Array<{ key: string; globalPct: number; game: string }> = [
    ...[85, 70, 55, 40, 25].map((pct, i) => ({ key: `typo1-${i}`, globalPct: pct, game: 'typo1' })),
    ...[70, 50, 35, 20].map((pct, i) => ({ key: `typo2-${i}`, globalPct: pct, game: 'typo2' })),
    ...[90, 60, 30].map((pct, i) => ({ key: `typo3-${i}`, globalPct: pct, game: 'typo3' })),
    ...[60, 45, 30, 15].map((pct, i) => ({ key: `typo4-${i}`, globalPct: pct, game: 'typo4' })),
    ...[17.3, 5.9, 3.6, 3.5, 3.4, 3.3, 2.7, 2.4, 1.9, 1.7].map((globalPct, i) => ({
      key: `gh-${i}`,
      globalPct,
      game: 'gonehome',
    })),
    ...[18.4, 7.7, 6, 4.4, 3.2, 2.7, 2.6, 2.1, 2, 1.9, 1.7, 1.7, 1.6, 1.4, 1.2, 1.1, 1.1, 1, 0.9].map(
      (globalPct, i) => ({ key: `vv-${i}`, globalPct, game: 'vvvvvv' }),
    ),
  ];

  const byGame = new Map<string, number[]>();
  for (const row of corpus) {
    const list = byGame.get(row.game);
    if (list) list.push(row.globalPct);
    else byGame.set(row.game, [row.globalPct]);
  }
  const typicalLogs = [...byGame.values()].map(medianLogPct).sort((a, b) => a - b);
  const typical =
    typicalLogs.length % 2 === 1
      ? typicalLogs[Math.floor(typicalLogs.length / 2)]!
      : (typicalLogs[typicalLogs.length / 2 - 1]! + typicalLogs[typicalLogs.length / 2]!) / 2;

  const scores = computeCorpusDifficultyScores(
    corpus.map((row) => ({
      key: row.key,
      globalPct: reanchorPct(row.globalPct, estimateGameDeflation(byGame.get(row.game)!, typical)),
    })),
  );

  const ghFinish = scores.get('gh-0')!; // 17.3% "walk to the end of the house"
  const ghSpeed = scores.get('gh-9')!; // 1.7% speedrun
  const vvFinish = scores.get('vv-0')!; // 18.4% genuinely hard platformer
  const vvMaster = scores.get('vv-18')!; // 0.9% ultra-rare

  assert.ok(ghFinish < 40, `Gone Home finish should be Bronze-band, got ${ghFinish}`);
  assert.ok(ghSpeed > ghFinish + 25, `spread should survive: ${ghSpeed} vs ${ghFinish}`);
  assert.ok(vvFinish < 40, `VVVVVV finish stays Bronze-band, got ${vvFinish}`);
  assert.ok(vvMaster >= 70, `VVVVVV master stays top-tier, got ${vvMaster}`);
  assert.ok(vvMaster > vvFinish);

  // Within-game ordering is preserved exactly (monotone transform):
  // higher global_pct must never score harder than lower, per game.
  for (const [game, pcts] of byGame) {
    const rows = corpus
      .filter((r) => r.game === game)
      .sort((a, b) => b.globalPct - a.globalPct);
    for (let i = 1; i < rows.length; i++) {
      assert.ok(
        scores.get(rows[i - 1]!.key)! <= scores.get(rows[i]!.key)!,
        `${game}: easier achievement scored harder at index ${i}`,
      );
    }
    assert.equal(rows.length, pcts.length);
  }
});
