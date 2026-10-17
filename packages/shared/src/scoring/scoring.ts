export const SCORING_VERSION = '2026-10-17-v2';

/**
 * Maximum magnitude (in score points) that the S6 NLP prior can nudge a score
 * away from its corpus anchor. Kept small so the corpus distribution and tiers
 * stay stable while genuinely hard/easy wording tips borderline achievements.
 */
export const NLP_NUDGE_SCALE = 5;

// Bronze / Silver / Gold / Diamond (Diamond = hardest)
export const DIFFICULTY_TIERS = ['Bronze', 'Silver', 'Gold', 'Diamond'] as const;
export type DifficultyTier = (typeof DIFFICULTY_TIERS)[number];

export interface TierBand {
  min: number;
  max: number;
  tier: DifficultyTier;
}

export const DEFAULT_TIERS: TierBand[] = [
  { min: 0, max: 39.99, tier: 'Bronze' },
  { min: 40, max: 69.99, tier: 'Silver' },
  { min: 70, max: 89.99, tier: 'Gold' },
  { min: 90, max: 100, tier: 'Diamond' },
];

export function tierForScore(score: number, bands: TierBand[] = DEFAULT_TIERS): DifficultyTier {
  const v = Math.max(0, Math.min(100, score));
  for (const b of bands) {
    if (v >= b.min && v <= b.max) return b.tier;
  }
  if (v >= 90) return 'Diamond';
  if (v >= 70) return 'Gold';
  if (v >= 40) return 'Silver';
  return 'Bronze';
}

export interface AchievementPct {
  apiName: string;
  pct: number;
}

// S1: conditional rarity (cross-game normalisation) — gate is max %
export function computeConditionalRarity(values: AchievementPct[]): Array<{
  apiName: string;
  pct: number;
  conditionalRarity: number;
  gate: number;
}> {
  if (values.length === 0) return [];
  const gate = Math.max(...values.map((v) => v.pct));
  if (gate <= 0) {
    return values.map((v) => ({ apiName: v.apiName, pct: v.pct, conditionalRarity: 0, gate }));
  }
  return values.map((v) => ({
    apiName: v.apiName,
    pct: v.pct,
    conditionalRarity: v.pct / gate,
    gate,
  }));
}

/**
 * Corpus-anchored global difficulty score.
 *
 * Ranks every achievement in the corpus by global_pct ascending (0% = hardest).
 * The score is the fraction of achievements in the corpus that are EASIER
 * (higher global_pct) than this one, scaled to [0, 100]. Tied values share the
 * average rank.
 *
 * This makes the score directly comparable across games: a Diamond means the
 * same thing everywhere.
 *
 * Percentages floor at 0.0 (Valve rounds to one decimal, so <0.05% is
 * indistinguishable from zero). Achievements at exactly 0.0 are treated as a
 * tied group and get lower confidence (see D11).
 */
export function computeCorpusDifficultyScores(
  achievements: Array<{ key: string; globalPct: number }>,
): Map<string, number> {
  const n = achievements.length;
  const scores = new Map<string, number>();
  if (n === 0) return scores;

  // sort ascending by global_pct (0% = hardest at index 0)
  const sorted = [...achievements].sort((a, b) => a.globalPct - b.globalPct);

  let i = 0;
  while (i < n) {
    let j = i;
    while (j + 1 < n && sorted[j + 1]!.globalPct === sorted[i]!.globalPct) j++;

    // achievements [i..j] share the same globalPct; use average index for tie-breaking
    const avgIndex = (i + j) / 2;
    const score = n > 1 ? (1 - avgIndex / (n - 1)) * 100 : 50;

    for (let k = i; k <= j; k++) {
      scores.set(sorted[k]!.key, score);
    }
    i = j + 1;
  }

  return scores;
}

/**
 * Confidence heuristic.
 *
 * Base confidence comes from how far the global percentage sits above Valve's
 * one-decimal floor (values at/under 0.05% are barely distinguishable from a
 * broken 0.0). It is then scaled by the game's estimated owner band (SteamSpy)
 * so that a rare-looking achievement in a game with a tiny player base is not
 * trusted as much as the same percentage in a game with millions of owners.
 *
 * - pct == 0 → very low (Valve floors at 0.0; cannot distinguish from broken)
 * - pct < 0.05 → low (near the floor)
 * - pct < 5 → medium-low
 * - pct < 20 → medium
 * - pct < 50 → medium-high
 * - pct >= 50 → high
 *
 * `ownerLow` (lower bound of the SteamSpy owner band) scales the result:
 * tiny bases are noisy, unknown bases are slightly discounted.
 */
export function computeConfidence(pct: number, ownerLow?: number | null): number {
  let base: number;
  if (pct <= 0) base = 0.15;
  else if (pct < 0.05) base = 0.3;
  else if (pct < 5) base = 0.5;
  else if (pct < 20) base = 0.65;
  else if (pct < 50) base = 0.8;
  else base = 0.9;

  let ownerFactor = 0.85;
  if (ownerLow != null && ownerLow > 0) {
    if (ownerLow < 500) ownerFactor = 0.5;
    else if (ownerLow < 5_000) ownerFactor = 0.7;
    else if (ownerLow < 50_000) ownerFactor = 0.85;
    else ownerFactor = 1;
  }

  return Number((base * ownerFactor).toFixed(3));
}

/**
 * Layer-1 prior difficulty for an achievement without corpus data (e.g. a game
 * the user does not own). Derived from the S6 NLP prior, scaled to [0,100].
 * Returns null when no NLP prior is available.
 */
export function computePriorDifficulty(nlpPrior: number | null | undefined): number | null {
  if (nlpPrior == null) return null;
  return Number((Math.max(0, Math.min(1, nlpPrior)) * 100).toFixed(2));
}

/**
 * S6 nudge applied on top of the corpus anchor: hard wording raises the score,
 * easy wording lowers it, by at most ±`NLP_NUDGE_SCALE`. Name-only
 * classifications (hidden achievements with no description) are half-weighted.
 */
export function computeNudge(nlpPrior: number | null | undefined, hasDescription: boolean): number {
  if (nlpPrior == null) return 0;
  const centred = (Math.max(0, Math.min(1, nlpPrior)) - 0.5) * 2;
  const confidence = hasDescription ? 1 : 0.5;
  return centred * NLP_NUDGE_SCALE * confidence;
}

export interface QuickWinInput {
  finalDifficulty: number | null | undefined;
  nlpPrior: number | null | undefined;
  conditionalRarity: number | null | undefined;
  unobtainable?: boolean | null;
}

/**
 * Quick win: an intrinsically easy achievement — a Bronze-tier, common
 * achievement (high conditional rarity) with no hard-wording NLP signal and not
 * flagged unobtainable. The UI intersects this with the user's locked set.
 */
export function isQuickWin(a: QuickWinInput): boolean {
  if (a.unobtainable) return false;
  if (a.finalDifficulty == null) return false;
  if (tierForScore(a.finalDifficulty) !== 'Bronze') return false;
  if ((a.nlpPrior ?? 0.5) > 0.5) return false;
  if ((a.conditionalRarity ?? 0) < 0.5) return false;
  return true;
}
