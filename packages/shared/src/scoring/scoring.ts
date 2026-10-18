export const SCORING_VERSION = '2026-10-18-v3';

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
 * Participation re-anchor (v3).
 *
 * Raw global_pct conflates two things: how hard an achievement is to earn,
 * and how many owners ever played the game in its achievement-bearing era.
 * Games that added achievements long after release (e.g. Gone Home) have
 * their whole percentage distribution deflated by the same participation
 * factor, which a pure corpus-percentile anchor reads as "this game is hard".
 *
 * The correction estimates a per-game deflation factor from the SHAPE of the
 * game's distribution: participation multiplies every percentage, so it shows
 * up as a location shift in log space. The game's median log percentage is
 * compared against the corpus-typical game median; the ratio (shrunk toward
 * 1.0 by sample size, and floored so uplift is bounded) is the deflation
 * factor. Adjusted percentages are then `min(100, pct / deflation)`.
 *
 * Because the transform is monotone per game, within-game ordering and spreads
 * are preserved — only the game's level re-anchors. Genuinely hardcore games
 * (VVVVV) share this shape with participation-deflated games, so the estimate
 * is deliberately bounded and shrunk rather than trusted blindly.
 */
export const REANCHOR_MAX_UPLIFT = 2.5;
export const REANCHOR_MIN_FACTOR = 1 / REANCHOR_MAX_UPLIFT;
const REANCHOR_SMOOTHING = 0.5;
const REANCHOR_SHRINK_HALF = 12;
const REANCHOR_MIN_ACHIEVEMENTS = 3;

function median(sorted: number[]): number {
  const n = sorted.length;
  if (n === 0) return 0;
  const mid = Math.floor(n / 2);
  return n % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** Median of log10(pct + smoothing) for one game's achievement percentages. */
export function medianLogPct(pcts: number[]): number {
  const logs = pcts.map((p) => Math.log10(Math.max(0, p) + REANCHOR_SMOOTHING));
  logs.sort((a, b) => a - b);
  return median(logs);
}

/**
 * Estimate a game's deflation factor (<1 = percentages sit below corpus
 * norms, as if few owners ever played). Returns exactly 1 for games with
 * fewer than `REANCHOR_MIN_ACHIEVEMENTS` percentages — too noisy to judge.
 */
export function estimateGameDeflation(
  pcts: number[],
  corpusTypicalLogMedian: number,
): number {
  if (pcts.length < REANCHOR_MIN_ACHIEVEMENTS) return 1;
  const raw = 10 ** (medianLogPct(pcts) - corpusTypicalLogMedian);
  // Shrink toward 1.0 by sample size: few achievements = weak evidence.
  const lambda = pcts.length / (pcts.length + REANCHOR_SHRINK_HALF);
  const shrunk = raw ** lambda;
  return Math.max(REANCHOR_MIN_FACTOR, Math.min(1, shrunk));
}

/** Apply the deflation correction to one achievement's percentage. */
export function reanchorPct(pct: number, deflation: number): number {
  return Math.min(100, pct / deflation);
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
