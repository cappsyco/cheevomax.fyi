# Scoring

Cheevomax's differentiator is **one difficulty score shared by every achievement
in every game**. Steam only shows per-game unlock percentages, which are not
comparable across games; Cheevomax anchors each achievement to the distribution
of the whole collected corpus.

The current implementation is version `2026-10-18-v3`
(`SCORING_VERSION` in `packages/shared/src/scoring/scoring.ts`).

## Pipeline

For an achievement with a global unlock percentage `pct`:

1. **Conditional rarity (S1).** Divide by the game's most-unlocked achievement
   (`gate = max(pct)`). This is a cross-game normalisation input; it is not used
   to order achievements within a game.
2. **Participation re-anchor (S7 replacement / v3).** Estimate whether the
   game's whole distribution sits below corpus norms, as happens when
   achievements were added long after release. Compare the game's median
   `log10(pct)` with the corpus-typical median, shrink the estimate toward `1.0`
   for small samples, and bound the uplift at `2.5x`. Adjusted percentage:
   `min(100, pct / deflation)`.
3. **Corpus percentile anchor.** Rank every achievement in the corpus by
   adjusted percentage ascending (`0%` is hardest). The score is the fraction of
   the corpus that is easier, scaled to `0–100`. Tied percentages share the
   average rank.
4. **NLP nudge (S6).** Parse the achievement name and description for
   difficulty signals (hard-mode wording, speedruns, no-death runs, exhaustive
   collection, online requirements, progression/participation wording). The
   prior nudges the corpus score by at most ±5 points. Name-only classifications
   (hidden achievements without a description) are half-weighted.
5. **Final score.** `clamp(anchor + nudge, 0, 100)`.

The score is stored as `final_difficulty` on `achievement_stats`, together with:

- `prior_difficulty` — the corpus-independent NLP prior (`nlp_prior * 100`),
  used as a fallback when no corpus data exists.
- `calibrated_difficulty` — the corpus anchor before the nudge.
- `conditional_rarity`, `gate_definition`, `confidence`.
- `evidence` — a JSON snapshot of the inputs and intermediate values.
- `scoring_version`.

## Tiers

Tiers are fixed absolute bands on the final score, so they mean the same thing
in every game:

| Tier | Score |
| --- | --- |
| Bronze | 0–39.99 |
| Silver | 40–69.99 |
| Gold | 70–89.99 |
| Diamond | 90–100 |

`tierForScore()` clamps out-of-range values.

## Confidence

`confidence` is a heuristic, not a statistical interval. It drops near Steam's
one-decimal floor (`0.0` cannot be distinguished from a broken achievement) and
for games with small owner bases, using SteamSpy owner bands where available.

## Quick wins

An achievement is a **quick win** when it is:

- not flagged unobtainable,
- Bronze tier,
- not hard-sounding according to the NLP prior,
- and common within its game (`conditional_rarity >= 0.5`).

The UI intersects quick wins with the user's still-locked achievements.

## What the score is not

- It is **not** a per-game ranking. Within a game, `pct` and any single gate are
  monotonic, so per-game normalisation cannot reorder achievements. Use the
  global score for cross-game comparison.
- It is **not stable forever**. As corpus coverage grows, percentile anchors
  move. Scores are versioned and every score stores its evidence so changes are
  explainable.
- It does **not** claim to reconstruct absolute player counts. Valve rounds
  percentages to one decimal, which makes that impossible; SteamSpy owner bands
  are used only as a confidence input and for noise rejection.
- It is **not** a measure of time investment. A short, precise challenge and a
  long grind can share a tier.

## Code and further reading

- `packages/shared/src/scoring/scoring.ts` — anchor, re-anchor, tiers,
  confidence, quick wins.
- `packages/shared/src/scoring/nlp.ts` — the S6 classifier.
- `apps/collector/src/lib/scoring.ts` — corpus rescoring and persistence.
- [data_sources_and_signals.md](data_sources_and_signals.md) — the full signal
  catalogue and design rationale.
- [decisions.md](decisions.md) — the decision log, including the validation
  spike that removed player-count reconstruction.
