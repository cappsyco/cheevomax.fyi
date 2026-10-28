# DATA SOURCES AND DIFFICULTY SIGNALS — ADDENDUM

Companion to: Steam Achievement Tracker — Project Specification
Purpose: expand the difficulty model beyond raw global unlock percentage,
and document every external data source with its API status and attribution
requirements.

---

## 1. PROBLEM RESTATED

Steam exposes only one difficulty signal: the global unlock percentage from
`ISteamUserStats/GetGlobalAchievementPercentagesForApp`. This conflates at
least five distinct causes:

1. Genuine mechanical difficulty
2. Achievements added after launch (small denominator of eligible players)
3. Achievements gated behind paid DLC (many owners can't attempt them)
4. Broken/unobtainable achievements (servers shut down, bugs, region locks)
5. Dilution — the majority of owners never launched the game

Goal: decompose these. Produce a difficulty score that is comparable across
games, works for games the user does not own, and carries an explicit
confidence value.

---

## 2. SIGNAL CATALOGUE

Each signal is tagged with:
- AVAILABILITY: `now` (single API call), `corpus` (needs accumulated data),
  `forward-only` (cannot be backfilled), `manual` (crowdsourced)
- SCOPE: `per-achievement` or `per-game`

### S1 — Conditional rarity  [AVAILABILITY: now] [per-achievement]

Raw percentages are diluted by owners who never played. Normalise against a
gate achievement.

    gate_pct = max(global_pct for all achievements in game)   # most unlocked
    conditional_rarity(a) = global_pct(a) / gate_pct

Alternative gates to evaluate during calibration:
- "Completed the story" achievement, if identifiable via description NLP
- median global_pct across the game's achievements
- an explicit "first launch / tutorial" achievement

Also compute a completionist-conditioned variant:

    completionist_rarity(a) =
        P(a) / P(player has >= 50% of the game's achievements)

IMPLEMENTATION NOTE (spike-corrected — see Section 8): gate selection does NOT
change WITHIN-GAME rankings. Any single per-game denominator (max%, median%,
story%, tutorial%) is a monotonic transform of the raw percentage, so rank order
is identical (spike: displacement 0, rho 1.0000, all games). The value of
conditional rarity is CROSS-GAME normalisation — it makes a 30% achievement in a
tutorial-heavy game comparable to a 30% in a game few owners ever launch, and it
gives per-game aggregates meaning. It must NOT be used as a within-game
difficulty sort; that needs per-achievement signals (S2/S6/S9). Store the
gate used per game in `achievement_stats.gate_definition` so scores remain
reproducible when the heuristic changes.

### S2 — Percentage velocity  [AVAILABILITY: forward-only] [per-achievement]

Snapshot global percentages on a schedule and store the time series.

    velocity(a, window) = (pct_now - pct_window_ago) / days_in_window

Interpretation:
- HIGH velocity + LOW absolute pct  => recently added achievement
- LOW velocity + LOW absolute pct   => genuinely hard (or broken)
- ZERO velocity over long window    => unobtainable / broken / server-shutdown

This is the primary mechanism for solving the "new achievement looks hard"
problem WITHOUT an "added date" field.

Requires a `achievement_pct_history` table (see Section 5).
Crawl priority: games in your users' libraries first, then by popularity.

### S3 — First-unlock archaeology  [AVAILABILITY: corpus] [per-achievement]

For a sample of public profiles, collect unlock timestamps via
`GetPlayerAchievements` (returns `apiname`, `achieved`, `unlocktime`).

    earliest_observed_unlock(a) = min(unlocktime) across sample
    inferred_added_after(a) = earliest_observed_unlock(a)

If `earliest_observed_unlock(a)` is substantially later than the game's
release date, the achievement was almost certainly added post-launch.

CAVEAT: this is a LOWER BOUND, not the true added date. Sample bias is
significant — you need launch-era players in the sample. Mitigate by
weighting toward profiles with high total playtime and long tenure.
Store `sample_size` alongside the estimate and suppress the signal below
a minimum threshold.

### S4 — Schema diffing  [AVAILABILITY: forward-only] [per-achievement]

Periodically fetch `GetSchemaForGame` and diff against the previous snapshot.

    new_achievement_detected(a) = a present in snapshot_N, absent in snapshot_N-1
    added_at(a) = timestamp of snapshot_N

Ground truth going forward. Cannot backfill. Schemas are near-static, so
poll infrequently (weekly) and cache indefinitely.

Store raw schema JSON per version in `schema_snapshots` for auditability.

### S5 — Patch note mining  [AVAILABILITY: now] [per-achievement]

`ISteamNews/GetNewsForApp` returns patch notes. Keyword/regex scan for
achievement additions ("added achievement", "new achievements", "achievements
for", etc.). Optionally classify with an LLM to extract the count and names.

Works RETROACTIVELY, unlike S4. Precision is moderate; use as corroboration.

### S6 — Description NLP prior  [AVAILABILITY: now] [per-achievement]

CRITICAL: this is the only per-achievement signal that works for games the
user does not own, which is required by the "recommend unowned games" feature.

Classify `displayName` + `description` into a difficulty prior. Patterns that
reliably indicate high difficulty:
- explicit difficulty modes ("Nightmare", "Hardcore", "Death March")
- speed constraints ("under 3 hours", "speedrun")
- no-death / no-hit / permadeath conditions
- exhaustive collection ("all 200", "every", "100%")
- multiplayer/online dependencies (also implies unobtainable risk)
Patterns indicating low difficulty:
- progression milestones ("complete chapter 1", "finish the tutorial")
- participation ("play a match", "launch the game")

Output: `nlp_difficulty_prior` in [0,1] plus `nlp_flags` (array of detected
patterns, e.g. ["speed_constraint", "permadeath", "online_required"]).

NOTE: `GetSchemaForGame` omits descriptions for hidden achievements. Handle
null gracefully; fall back to name-only classification and lower confidence.

> **Implemented (Week 3):** `packages/shared/src/scoring/nlp.ts` — regex/keyword
> rules (`HARD_RULES` / `EASY_RULES`) over `displayName` + `description`,
> baseline 0.5 ± 0.15 per matching rule, clamped to [0,1]. Output stored on
> `achievement_stats.nlp_difficulty_prior` and `.nlp_flags`. Applied to the score
> as a bounded ±5 nudge (see Section 4, v2). `GetSchemaForGame` is fetched by
> the collector (first crawl + weekly refresh) and raw JSON is kept in
> `schema_snapshots` for S4.

### S7 — Absolute player count reconstruction  [AVAILABILITY: UNAVAILABLE — spike-verified 2026-10-17] [per-game]

> **DO NOT BUILD ON THIS SIGNAL.** The premise below (16-digit percentages) is
> false. Since July 2018 `GetGlobalAchievementPercentagesForApp` returns ONE
> decimal (e.g. `"83.7"`), and community stats pages are one-decimal and
> login-gated. With one decimal, the smallest consistent denominator is ≤~1000
> for every game (every multiple of it also fits), versus real player bases of
> 10M+. The Day-2 spike measured **0/19 games within 2x** of SteamSpy owner
> bands. Use **SteamSpy owner bands** for noise rejection instead
> (`game_player_estimates.method = 'steamspy_band'`). Retained below for history.

Steam's achievement API returns percentages at high precision (~16 digits).
Find the smallest integer player count N such that `round(pct_i * N)` is an
integer for all achievements i. That N approximates the tracked player base.

Enables:
- converting percentages to counts
- computing confidence intervals
- rejecting noise (a 0.4% achievement in a 200-player game is meaningless)
- detecting anomalies (sudden denominator growth = influx of new owners)

Credit: technique popularised by Tyler Glaiel and adopted by Steam Spy.
Implement carefully; known to degrade on very large titles.

### S8 — Dependency & mutual exclusivity  [AVAILABILITY: corpus] [per-achievement]

From co-occurrence across your user corpus:

    if P(A and B) ~= min(P(A), P(B))  => A and B travel together
    if P(A and B) ~= P(A) * P(B)      => independent
    if P(A and B) ~= 0 while both > 0 => MUTUALLY EXCLUSIVE

Mutual exclusivity is a UX-critical output: never recommend an achievement
that is permanently blocked by an earlier branching choice. Surface as
`conflicts_with: [achievement_ids]`.

### S9 — Playtime-at-unlock  [AVAILABILITY: forward-only] [per-achievement]

Combine `unlocktime` with playtime snapshots. Median hours-to-unlock across
your corpus is a far better difficulty proxy than percentage.

Cannot be computed retroactively for existing unlocks — you only know total
playtime NOW, not at unlock time. Solve by snapshotting playtime regularly
and interpolating. Mark all pre-launch unlocks as unknown.

### S10 — Community difficulty votes  [REMOVED — 2026-10-17] [per-game]

**Dropped from the plan.** The scoring model is now fully corpus-anchored
(global % percentile + S6 NLP nudge), so user voting is no longer part of the
product. No vote widget, no `achievement_votes` table. See D12.

### S11 — Cross-platform divergence  [AVAILABILITY: now] [per-game]

For multiplatform titles, compare Steam % against console rarity. Large
divergence flags structural issues: platform-exclusive achievements, DLC
bundling differences, or cheat prevalence on one platform. Manual/low-volume;
use as a sanity check, not a primary signal.

### S12 — Corpus hygiene  [AVAILABILITY: corpus] [per-game, per-achievement]

Two filters that must run BEFORE any scoring:

a) CHEATER FILTER — exclude profiles where all achievements share an
   identical or near-identical unlock timestamp, or where the full set
   unlocked implausibly fast relative to total playtime.

b) SPAM-GAME SEGMENTATION — games with extreme achievement counts or
   trivially granted sets distort aggregate models. Flag and segment them
   rather than mixing into the corpus.

---

## 3. EXTERNAL DATA SOURCES

Legend: CONFIRMED = public API verified in research. UNCONFIRMED = no public
API found; do NOT architect around it.

### 3.1 CONFIRMED — safe to depend on

| Source | Endpoint / Auth | Provides | Attribution |
|---|---|---|---|
| Steam Web API (Valve) | api.steampowered.com, free API key | Global %, schema, per-user achievements + unlocktime, owned games, news | Steam API Terms of Use. Commonly cited ceiling ~100k req/day |
| Steam Store API | store.steampowered.com/api/appdetails, appreviews — no key | Release date, genres, categories, review counts, **header art (`header_image`)** | Unofficial/undocumented. Cache hard, throttle politely |
| SteamSpy | steamspy.com/api.php — no key | Owner bands, tags, CCU, price | Credit SteamSpy / Sergey Galyonkin |
| IGDB | api.igdb.com, Twitch OAuth2 | Rich metadata, genres, similar games, franchises | Free non-commercial under Twitch Dev Agreement; commercial use requires a partnership agreement per IGDB's FAQ |
| HowLongToBeat | NO OFFICIAL API — use community wrappers | mainStory / mainExtra / completionist hours; maps to steamAppId | Credit HowLongToBeat (owned by Ziff Davis/IGN). Community wrappers: Crashdummy/HowLongToBeatApi, ckatzorke/howlongtobeat, howlongtobeat-js |
| RetroAchievements | api-docs.retroachievements.org, free API key | Includes Progression (avg time-to-unlock) and Unlocks Distribution endpoints | Credit RetroAchievements. Retro/emulated titles only — useful as a design model |

NOTE on header art: newer Steam titles serve their banner beneath a hashed
`store_item_assets` path
(`shared.akamai.steamstatic.com/store_item_assets/steam/apps/{appid}/{hash}/header.jpg`)
that the legacy `cdn.cloudflare.steamstatic.com/steam/apps/{appid}/header.jpg`
path 404s. The hash is only discoverable via the store API's `header_image`
field, so the collector resolves and stores it in `games.header_image`
(`pnpm store`, and a small per-tick budget for new titles), falling back to the
legacy path when absent. See `packages/shared/src/steam/store.ts`.

WARNING on SteamSpy: a 2026 third-party comparison reported that SteamSpy's
playtime fields (average_forever, median_forever) now return literal zeros
while owner bands still update. Verify before relying on any playtime field.

### 3.2 UNCONFIRMED — do not depend on

| Source | Status | Note |
|---|---|---|
| Exophase | No public API. Admin stated on their forum it is planned but unavailable | Multi-platform trophy aggregation |
| TrueSteamAchievements / TrueAchievements | No public API found | Has community difficulty votes + completion time estimates — valuable but not rentable |
| SteamHunters | No public API found | Per-achievement %, completion time estimates |
| SteamDB | No public API found | Used as a reference dataset in academic achievement research |
| Completionist.me | No public API found | Achievement insights |

STRATEGIC IMPLICATION: community-rated difficulty data lives only behind
these sites with no API. That motivated S10 — but since S10 was removed
(2026-10-17, D12), the approach is instead to derive difficulty ourselves from
our own crawled corpus (global % percentile + S6 NLP nudge), not to integrate
anyone else's rating system.

### 3.3 Academic references

- DIVA thesis analysing achievement completion rates across Steam and
  PSNProfiles, using SteamDB for achievement list validation.
- arXiv 2404.15295 — persistence in completing tasks measured via the
  proportion of players achieving game achievements.
- HAL hal-01771293 — mining video game completion achievements, including
  achievements dependent on difficulty settings.

Use for model validation and to justify design choices. Cite properly.

---

## 4. SCORING ARCHITECTURE — ONE GLOBAL METRIC (the USP)

The product ships **one difficulty score per achievement, produced by the same
logic for every game**, so scores are directly comparable across the whole
catalogue (see `decisions.md` D12). This is the differentiator: Steam exposes
only per-game unlock percentages, which cannot be compared game-to-game.

The score is anchored to the **corpus distribution** — an achievement's rank
among *every* achievement we have crawled — then nudged by per-achievement
signals, and refined by corpus signals as they mature. Presentation is **four
global tiers** on that score (absolute bands, same meaning everywhere):
**Bronze / Silver / Gold / Diamond**.

Implementation-wise this is still computed in two layers (a prior that works
with no corpus data, and an empirical calibration once the corpus exists) whose
outputs combine into the single `final_difficulty`. The layers are an
implementation detail; the *product* is one global metric.

### Layer 1 — Intrinsic prior (works for ANY game, including unowned)

Inputs: S6 (description NLP), S1 (raw + conditional rarity, cross-game), SteamSpy
owner bands (noise rejection — S7 is unavailable, see Section 2), genre,
achievement count, positional index, HLTB completionist hours, DLC grouping.

Output: `prior_difficulty` in [0,100], `prior_confidence` in [0,1].

This layer powers the "recommend games you don't own" feature. It must never
require corpus data.

### Layer 2 — Empirical calibration (requires accumulated corpus)

Inputs: S2 (velocity), S3 (first-unlock), S4 (schema diff), S8 (dependencies),
S9 (playtime-at-unlock), S12 (hygiene).

Output: `calibrated_difficulty`, `confidence`, `evidence[]`.

### Combination

    final = w * calibrated + (1 - w) * prior
    w = f(corpus_coverage, sample_size, data_maturity)

Ship `final`, `confidence`, and a human-readable `evidence` array on every
achievement. Never present a low-confidence score as authoritative — a
brand-new game should read "estimated, low confidence".

### Tiers

Fixed global bands on `final_difficulty` → **Bronze / Silver / Gold / Diamond**
(Diamond = hardest). Absolute, not per-game relative, so a Diamond means the
same thing in every game. Thresholds live with the scoring version.

### Implementation status — v2 (`scoring_version = 2026-10-17-v2`)

The two-layer prior/calibration model above is the target. **v2 ships the
corpus anchor as the score plus a small S6 NLP nudge**, so tiers are meaningful
from the first crawl and hard/easy wording still tips borderline achievements.

- **Score** = percentile of the achievement's `global_pct` within the whole
  crawled corpus, ascending by rarity (0% = hardest), then a small S6 nudge.
  The hardest achievement in the corpus scores ~100, the easiest ~0. Ties share
  the average rank. Monotonic in `global_pct` before the nudge.
- **S6 nudge** = `(nlp_prior - 0.5) * 2 * 5` points, half-weighted when the
  achievement has no description (hidden), from the S6 regex/keyword classifier
  over `displayName` + `description`. Bounded to ±5 so the corpus distribution
  and tier proportions stay stable. See `scoring/nlp.ts`.
- **Tier bands** on the final score: Bronze `[0, 40)`, Silver `[40, 70)`,
  Gold `[70, 90)`, Diamond `[90, 100]`. Because the score is a percentile, the
  corpus is split ~40/30/20/10 across the tiers by construction.
- **`prior_difficulty`** = the corpus-independent Layer-1 prior
  (`nlp_prior * 100`), i.e. the S6 estimate. It is the fallback score for games
  with no corpus data (e.g. a game the user does not own) and the seed for the
  Phase-2 recommender.
- **`calibrated_difficulty`** = the raw corpus percentile (the anchor).
- **`conditional_rarity`** (S1, `pct / max_pct` within the game) is computed and
  stored as a signal; v1/v2 do **not** fold it into the score (ranking by
  `global_pct` already orders across games; conditional rarity is a per-game
  constant that does not change within-game order — Section 8).
- **`confidence`** = a base from how far `pct` sits above Valve's one-decimal
  floor, scaled by the SteamSpy owner band (`game_player_estimates`). Tiny or
  unknown player bases are discounted; `pct == 0` is treated as "≤0.05%,
  unknown" (D11).
- **NLP input requires `GetSchemaForGame`** (display name + description), which
  is fetched per game on first crawl and refreshed weekly; schemas are stored in
  `schema_snapshots` (raw JSON) for S4.

> v2 consequence to watch: since the score is a corpus percentile, the tier
> *boundaries in raw `global_pct`* drift as coverage grows. That is intended
> ("same meaning in every game"), and every reclassification is versioned and
> reversible.

### Quick wins (Week 3)

`quick_wins` are intrinsically easy achievements: **Bronze tier, conditional
rarity ≥ 0.5 (common within the game), NLP prior ≤ 0.5 (no hard wording), not
unobtainable**. The UI intersects this with the user's locked set, so "quick
wins for you" = easy achievements you have not unlocked yet. Selection logic
lives in `isQuickWin()` (`scoring/scoring.ts`) and is exposed per achievement by
`GET /api/games/:appid/achievements`.

### Versioning & reclassification

The logic is versioned (`scoring_version` on every score). As coverage/data
grow, scores are recomputed and achievements may be reclassified. Every score
keeps its `evidence`; reclassification must be explainable and visible (a
changelog of re-rated achievements), never silent.

### Derived per-game outputs

- `completion_difficulty` — aggregate across achievements
- `estimated_hours_to_100` — HLTB completionist blended with corpus medians
- `unobtainable_achievements[]` — from S2 zero-velocity detection
- `mutually_exclusive_groups[]` — from S8
- `quick_wins[]` — high conditional rarity, low NLP prior, no conflicts
- `recommended_next[]` — shortest path to 100%, respecting conflicts

---

## 5. SCHEMA ADDITIONS

> **Database note:** SQL below is written in Postgres dialect for reference.
> Implementation uses MySQL/MariaDB via Drizzle — translate types:
> `NUMERIC(20,16)` → `DOUBLE` (the S7 precision rationale is obsolete — Valve
> rounds to one decimal, see Section 2 / D11), `TIMESTAMPTZ` → epoch-millisecond
> `BIGINT`, `TEXT[]` → JSON text.
> Drizzle models are the source of truth once written.

```sql
-- Time series of global percentages (powers S2)
CREATE TABLE achievement_pct_history (
  id BIGSERIAL PRIMARY KEY,
  appid INTEGER NOT NULL,
  achievement_api_name VARCHAR(128) NOT NULL,
  global_pct NUMERIC(20,16) NOT NULL,   -- one-decimal API value; REAL suffices
  captured_at TIMESTAMPTZ NOT NULL,
  UNIQUE (appid, achievement_api_name, captured_at)
);
CREATE INDEX ON achievement_pct_history (appid, achievement_api_name, captured_at DESC);

-- Raw schema snapshots (powers S4, auditability)
CREATE TABLE schema_snapshots (
  id BIGSERIAL PRIMARY KEY,
  appid INTEGER NOT NULL,
  schema_version VARCHAR(64),
  raw_json JSONB NOT NULL,
  captured_at TIMESTAMPTZ NOT NULL
);

-- Extended achievement stats
ALTER TABLE achievement_stats
  ADD COLUMN conditional_rarity NUMERIC(6,4),
  ADD COLUMN gate_definition VARCHAR(64),
  ADD COLUMN velocity_recent NUMERIC(10,6),
  ADD COLUMN earliest_observed_unlock TIMESTAMPTZ,
  ADD COLUMN inferred_added_at TIMESTAMPTZ,
  ADD COLUMN added_at_source VARCHAR(16),   -- 'schema_diff' | 'patch_note' | 'archaeology'
  ADD COLUMN nlp_difficulty_prior NUMERIC(4,3),
  ADD COLUMN nlp_flags TEXT[],
  ADD COLUMN conflicts_with VARCHAR(128)[],
  ADD COLUMN unobtainable_flag BOOLEAN DEFAULT FALSE,
  ADD COLUMN prior_difficulty NUMERIC(5,2),
  ADD COLUMN calibrated_difficulty NUMERIC(5,2),
  ADD COLUMN final_difficulty NUMERIC(5,2),
  ADD COLUMN confidence NUMERIC(4,3),
  ADD COLUMN evidence JSONB;

-- Estimated player base (noise rejection)
-- S7 reconstruction is unavailable (see Section 2); populate from SteamSpy
-- owner bands instead, method = 'steamspy_band', confidence from band width.
CREATE TABLE game_player_estimates (
  appid INTEGER PRIMARY KEY,
  estimated_players BIGINT,
  method VARCHAR(32),
  confidence NUMERIC(4,3),
  computed_at TIMESTAMPTZ
);

-- (achievement_votes dropped — S10 removed 2026-10-17, see D12)

-- Playtime snapshots (powers S9)
CREATE TABLE playtime_snapshots (
  id BIGSERIAL PRIMARY KEY,
  user_id INTEGER REFERENCES users(id),
  appid INTEGER NOT NULL,
  playtime_minutes INTEGER NOT NULL,
  captured_at TIMESTAMPTZ NOT NULL
);
```

---

## 6. BUILD ORDER (revised — current, matches decisions.md D9)

Priority is driven by "which signal can I ship first with the least data".
Collector starts Day 1 so S2/S4 time series accumulate while the webapp is built.
Hosting constraint: collector is a cron tick, not a daemon (D2).

| When | What |
|---|---|
| Day 1–2 | Collector MVP (cron tick, `achievement_pct_history` writer, bootstrap seed from SteamSpy top ~300) + 20-game validation spike. Monorepo scaffold in parallel. **Done.** |
| Day 3 | Spike verdict written into docs; pivot or proceed on scoring model. **Done** — S7 dropped, S1 reframed (D11). |
| Week 1 | Steam OpenID login, fetch own library, read-only dashboard (completion %, playtime). **First live webapp.** **Done.** |
| Week 2 | Scoring v1: S1 conditional rarity (cross-game) + SteamSpy owner bands for noise rejection, confidence values, Bronze/Silver/Gold/Diamond global tiers (D12). Within-game ordering uses positional index until S6/S2/S9 land. **Done** (`2026-10-17-v1`). |
| Week 3 | S6 regex/keyword NLP prior, quick-wins view, filters. **Done** (`2026-10-17-v2`): `GetSchemaForGame` fetch + `schema_snapshots`, `scoring/nlp.ts` classifier (±5 nudge, `nlp_flags`), `prior_difficulty` (Layer-1), `GET /api/games/:appid/achievements`, game detail view with tier filters + locked/quick-win toggles + search. |
| Week 4 | ~~S10 voting widget~~ **removed (2026-10-17)**. Methodology page, attribution footer, GDPR export/delete. **Done** (2026-10-28): `/methodology` view, site-wide footer, `GET /api/account/export` + `DELETE /api/account`. |
| Week 4.5 | Hidden-achievement descriptions via `steamcommunity.com` (D4 amendment), expose per-achievement score metric, achievement icons, library search, header art via store API (`games.header_image`). **Done.** |

Phase 2 (once corpus data matures — calendar-driven, not fixed):
- S8 dependency / exclusivity detection
- Unobtainable achievement detection (S2 zero-velocity)
- Unowned-game recommender (Layer 1 only)
- S9 playtime-at-unlock interpolation, S3 archaeology backfill
- Blend Layer 1 + Layer 2 with confidence weighting

---

## 7. LEGAL, ETHICAL & ATTRIBUTION REQUIREMENTS

- Comply with the Steam API Terms of Use. Do not redistribute Valve data
  wholesale; present derived/aggregated values.
- Attribute every third-party source visibly: SteamSpy, IGDB, HowLongToBeat,
  RetroAchievements, and any academic work used for validation.
- Respect robots.txt and rate limits for any HTML source. Prefer official
  APIs; treat scraping as a last resort with a documented fallback.
- Cache aggressively. Snapshot schedules should scale with your user base,
  not with the size of the Steam catalogue.
- GDPR: support data export and deletion. Unlock timestamps are behavioural
  data tied to a real identity — treat accordingly.
- Never expose the Steam API key client-side.
- Publish your difficulty methodology. Users will distrust an opaque score,
  and transparency is the cheapest defence against accusations of bias.

---

## 8. VALIDATION SPIKE — RESULTS (Day 2, complete)

Run 2026-10-17 over 20 games / 3,739 pooled achievements
(`apps/collector/src/spike.ts`). Verdicts (full detail in `decisions.md` D11):

| Question | Result | Verdict |
|---|---|---|
| Does conditional rarity reorder achievements? | **Within a game: 0 displacement (rho 1.0000), all 20 games.** Across games: 96.4% of pooled achievements move >10 positions (rho 0.9734). | **Partial pass, reframed.** `gate = max%` is a constant per game, so it can never reorder within a game. Keep S1 as a cross-game normalisation only; sort within a game by per-achievement signals (S2/S6/S9). |
| Does precision reconstruction recover player counts? | **FAIL — 0/19 within 2x.** Minimal consistent denominator was 681–992 for every game; SteamSpy bands were 10M–50M. Valve rounded API percentages to one decimal in July 2018. | **S7 dropped.** Use SteamSpy owner bands for noise rejection. Confidence intervals / denominator-growth detection dropped. |

Also observed: percentages floor at `0.0`, so sub-0.05% achievements are
indistinguishable from each other and from broken ones. Treat `0.0` as
"≤0.05%, unknown" with lowered confidence.

---

## 9. COLLECTOR DESIGN NOTES (FOR PHASE 2)

### User-library-driven frontier with bootstrap

The crawl frontier needs two sources:
1. **Bootstrap seed list** — top 100-500 games by SteamSpy owner bands (runs regardless of users)
2. **User library frontier** — all games in your users' libraries (grows over time)

### Priority queue mechanics

Every discovered `appid` gets:
- A `next_crawl_at` timestamp
- A `priority_score` based on:
  - Number of users who own it (higher = more frequent)
  - Recent velocity (high change = more frequent)
  - Days since last crawl (decay function)

Formula sketch:
```
priority_score = (user_count_weight * num_users) +
                 (velocity_weight * abs(pct_change)) +
                 (staleness_weight * days_since_crawl)
```

Revisit interval scales inversely with priority:
- High priority (popular + volatile): every 1-3 days
- Medium priority: every 7-14 days
- Low priority: every 30-60 days

### Schema write strategy

Batch writes to `achievement_pct_history` to minimize DB pressure.
Consider a staging table (`achievement_pct_staging`) that gets flushed
periodically to avoid transaction overhead per game.
