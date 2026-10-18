import { and, eq, sql } from 'drizzle-orm';
import {
  achievementPctHistory,
  achievementStats,
  type Db,
  SCORING_VERSION,
  computeConditionalRarity,
  computeConfidence,
  computeCorpusDifficultyScores,
  computeNudge,
  computePriorDifficulty,
  estimateGameDeflation,
  medianLogPct,
  reanchorPct,
  tierForScore,
} from '@cheevomax/shared';
import { loadOwnerLows } from './owners';

interface LatestRow {
  appid: number;
  achievementApiName: string;
  globalPct: number;
  nlpPrior: number | null;
  description: string | null;
}

export interface RescoreResult {
  games: number;
  achievements: number;
  updated: number;
}

/**
 * Load the most recent snapshot of every achievement across the whole corpus,
 * joined to any S6 NLP prior already stored on achievement_stats.
 */
async function loadLatestAchievements(db: Db): Promise<LatestRow[]> {
  return db
    .select({
      appid: achievementPctHistory.appid,
      achievementApiName: achievementPctHistory.achievementApiName,
      globalPct: achievementPctHistory.globalPct,
      nlpPrior: achievementStats.nlpDifficultyPrior,
      description: achievementStats.description,
    })
    .from(achievementPctHistory)
    .leftJoin(
      achievementStats,
      and(
        eq(achievementStats.appid, achievementPctHistory.appid),
        eq(achievementStats.achievementApiName, achievementPctHistory.achievementApiName),
      ),
    )
    .where(sql`
      ${achievementPctHistory.capturedAt} = (
        SELECT MAX(h2.captured_at)
        FROM achievement_pct_history h2
        WHERE h2.appid = ${achievementPctHistory.appid}
      )
    `);
}

function clamp100(v: number): number {
  return Math.max(0, Math.min(100, v));
}

/**
 * Recompute the global (corpus-anchored) difficulty score for every achievement
 * we have data for and persist it to achievement_stats.
 *
 * `final_difficulty` = participation-reanchored corpus percentile anchor + a
 * small S6 NLP nudge. Games whose whole percentage distribution sits below
 * corpus norms (e.g. achievements added long after release) get a bounded
 * upward re-anchor before ranking; see `estimateGameDeflation` (S7).
 * `prior_difficulty` is the corpus-independent Layer-1 prior (S6), used as the
 * fallback when no corpus data exists (e.g. a game the user does not own).
 *
 * One score per achievement, identical logic for every game, so tiers are
 * directly comparable across the catalogue (D12).
 */
export async function rescoreCorpus(db: Db): Promise<RescoreResult> {
  const rows = await loadLatestAchievements(db);
  if (rows.length === 0) return { games: 0, achievements: 0, updated: 0 };

  // Per-game conditional rarity (S1 cross-game normalisation).
  const byGame = new Map<number, LatestRow[]>();
  for (const row of rows) {
    const list = byGame.get(row.appid);
    if (list) list.push(row);
    else byGame.set(row.appid, [row]);
  }

  interface Prepared {
    appid: number;
    apiName: string;
    globalPct: number;
    pctAdjusted: number;
    deflation: number;
    conditionalRarity: number;
    gate: number;
    nlpPrior: number | null;
    hasDescription: boolean;
  }

  // Participation re-anchor (S7/v3): estimate each game's deflation factor
  // from its distribution shape, then rank the corpus on adjusted percentages.
  const gameTypicalLogs = [...byGame.values()].map((list) =>
    medianLogPct(list.map((r) => r.globalPct)),
  );
  gameTypicalLogs.sort((a, b) => a - b);
  const corpusTypicalLogMedian =
    gameTypicalLogs.length % 2 === 1
      ? gameTypicalLogs[Math.floor(gameTypicalLogs.length / 2)]!
      : (gameTypicalLogs[gameTypicalLogs.length / 2 - 1]! +
          gameTypicalLogs[gameTypicalLogs.length / 2]!) /
        2;

  const prepared: Prepared[] = [];
  for (const [appid, list] of byGame) {
    const cr = computeConditionalRarity(
      list.map((r) => ({ apiName: r.achievementApiName, pct: r.globalPct })),
    );
    const gate = cr[0]?.gate ?? 0;
    const deflation = estimateGameDeflation(
      list.map((r) => r.globalPct),
      corpusTypicalLogMedian,
    );
    const byName = new Map(list.map((r) => [r.achievementApiName, r]));
    for (const c of cr) {
      const src = byName.get(c.apiName);
      prepared.push({
        appid,
        apiName: c.apiName,
        globalPct: c.pct,
        pctAdjusted: reanchorPct(c.pct, deflation),
        deflation,
        conditionalRarity: c.conditionalRarity,
        gate,
        nlpPrior: src?.nlpPrior ?? null,
        hasDescription: (src?.description ?? '').trim().length > 0,
      });
    }
  }

  // Corpus-anchored difficulty: rank among ALL achievements crawled, using
  // participation-adjusted percentages.
  const difficulty = computeCorpusDifficultyScores(
    prepared.map((p) => ({
      key: `${p.appid}:${p.apiName}`,
      globalPct: p.pctAdjusted,
    })),
  );

  const now = Date.now();
  const ownerLows = await loadOwnerLows(db);
  let updated = 0;

  await db.transaction(async (tx) => {
    for (const p of prepared) {
      const key = `${p.appid}:${p.apiName}`;
      const calibratedDifficulty = difficulty.get(key) ?? 0;
      const priorDifficulty = computePriorDifficulty(p.nlpPrior) ?? calibratedDifficulty;
      const nudge = computeNudge(p.nlpPrior, p.hasDescription);
      const finalDifficulty = clamp100(calibratedDifficulty + nudge);
      const ownerLow = ownerLows.get(p.appid) ?? null;
      const confidence = computeConfidence(p.globalPct, ownerLow);
      const evidence = JSON.stringify({
        gate: p.gate,
        globalPct: p.globalPct,
        pctAdjusted: Number(p.pctAdjusted.toFixed(3)),
        deflation: Number(p.deflation.toFixed(4)),
        conditionalRarity: Number(p.conditionalRarity.toFixed(4)),
        ownerLow,
        nlpPrior: p.nlpPrior,
        nudge: Number(nudge.toFixed(2)),
        anchor: 'corpus_distribution_reanchored',
        corpusSize: prepared.length,
        tier: tierForScore(finalDifficulty),
      });

      const result = await tx
        .insert(achievementStats)
        .values({
          appid: p.appid,
          achievementApiName: p.apiName,
          globalPct: p.globalPct,
          conditionalRarity: p.conditionalRarity,
          gateDefinition: `max_pct=${p.gate.toFixed(3)}`,
          priorDifficulty,
          calibratedDifficulty,
          finalDifficulty,
          confidence,
          evidence,
          scoringVersion: SCORING_VERSION,
          lastUpdated: now,
        })
        .onDuplicateKeyUpdate({
          set: {
            globalPct: p.globalPct,
            conditionalRarity: p.conditionalRarity,
            gateDefinition: `max_pct=${p.gate.toFixed(3)}`,
            priorDifficulty,
            calibratedDifficulty,
            finalDifficulty,
            confidence,
            evidence,
            scoringVersion: SCORING_VERSION,
            lastUpdated: now,
          },
        });
      if (result[0].affectedRows > 0) updated += 1;
    }
  });

  return { games: byGame.size, achievements: prepared.length, updated };
}
