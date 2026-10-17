# DECISIONS LOG (ADR-lite)

Confirmed with project owner: 2026-10-17. Settled questions live here — do not re-litigate without updating this file.

## D1 — Stack
TypeScript monorepo on pnpm workspaces:
- `apps/api` — Fastify HTTP server (auth, dashboard API, serves the built web app)
- `apps/collector` — scheduled worker (cron tick, not a long-running daemon)
- `apps/web` — React + Vite + Tailwind (static build)
- `packages/shared` — types + scoring logic shared by api and collector

ORM: Drizzle. Database: SQLite (see D2/D3).

## D2 — Hosting
Krystal shared (cPanel). Node apps run via cPanel "Setup Node.js App" (Passenger on LiteSpeed).
Implications:
- Krystal support covers only getting a simple Node app to start; application issues are ours.
- No long-running daemon: the collector runs as a cron tick (every 5–15 minutes), processes due items, then exits. A guard flag prevents overlapping ticks.
- Single server, local disk only — no external services.
- Set the cPanel Node selector to **22** (confirmed 22.23.3 is available).

## D3 — Database: SQLite (not Postgres/Mongo)
Chosen to avoid running or renting a separate database service.
- WAL mode; the only writers are the web app and the collector tick — write volume is tiny.
- Backup = file copy; included in cPanel account backups.
- Percentages stored as `REAL` (float64). The old "full 16-digit precision required for S7" rationale is obsolete — Valve rounds API percentages to one decimal (see D11). `REAL` is retained as the natural type.
- Drizzle keeps a Postgres migration path open if hosting outgrows shared.

## D4 — Steam API: official Valve endpoints only
All fetches from `api.steampowered.com` with a free API key. steamapis.com and other third-party wrappers are not depended on. Rate limit is treated as unknown — assume well below the folklore "~100k/day" and route every fetch through a single budgeted queue with a token bucket.

**Amendment (2026-10-17): `steamcommunity.com` stats pages are permitted.** `GetSchemaForGame` omits the `description` for hidden achievements, so the only official source for those strings is the community stats page (`steamcommunity.com/stats/{appid}/achievements`), whose SSR payload (`<script id="valve-ssr-data">`) embeds full achievement details including hidden descriptions and icons. This is a Valve-operated domain (not a third-party wrapper), fetches are paced through the same token bucket, results only fill gaps (never overwrite official schema values — enforced with `coalesce`), and failures are non-fatal. See `packages/shared/src/steam/community.ts` and `pnpm community`.

## D5 — Auth
Steam OpenID 2.0 (not OAuth2 — Steam has no scopes). Visibility is governed by Steam profile privacy; private profiles degrade gracefully. Store only `steam_id` and public display data.

## D6 — NLP difficulty prior (S6)
Regex/keyword rules first. No LLM calls in Phase 1 — explainable, zero marginal cost, unit-testable. LLM reclassification is a post-Phase-1 option.

## D7 — No public API (for now)
The website is the product. The accumulated corpus (percentage history + the derived cross-game metric) stays private — it is the moat.

## D8 — Deferred to Phase 2+
Unowned-game recommender, HowLongToBeat integration (no official API + ToS risk), S8 dependency detection, S9 playtime-at-unlock, S3 first-unlock archaeology, social features, mobile/extension.

## D9 — Phase 1 webapp
Webapp ships early (Week 1: OAuth + own library + read-only dashboard) rather than after the collector matures. Collector still starts Day 1 so S2/S4 history accumulates while the UI is built.

## D10 — Runtime & dev environment
- **Node 22 LTS** (`>=22.14`) is the target for both dev and production (Krystal confirmed supports 22.23.3). Node 20 is EoL (March 2026) and cannot load `better-sqlite3` v13: v13 is built against **Node-API 10** (shipped in Node 22.14+), while Node 20.x only supports Node-API 9, which manifests as a segfault at module registration with no useful error.
- Krystal's shared-hosting glibc is older than the glibc used by the `better-sqlite3@13` Linux prebuild. Use exact `better-sqlite3@12.4.1`, which supports Node 22, and set `npm_config_build_from_source=true` when installing on the host so node-gyp builds against its system libraries. Requires `make`, `g++`, and Python 3 (available on the reported host).
- All development happens inside the **devcontainer** (`.devcontainer/`), a Node 22 image with `build-essential` for native modules. Do not treat the host machine as the dev environment.
- Production: Krystal cPanel "Setup Node.js App" supports Node 22 (confirmed selectable as 22.23.3). Set the Node selector to **22**.

## D11 — Validation spike verdict (2026-10-17)
Day-2 spike over 20 games / 3,739 pooled achievements (`apps/collector/src/spike.ts`, `pnpm --filter @cheevomax/collector spike`). Two load-bearing assumptions tested:

- **S7 (player-count reconstruction) is dead.** `GetGlobalAchievementPercentagesForApp` returns percentages rounded to ONE decimal (verified live: `"83.7"`). It returned ~16 digits before July 2018, which the Glaiel/barter.vg technique depended on; Valve removed that precision and never restored it (confirmed by SteamApis docs and 2018 reporting). With one decimal the smallest consistent denominator is ~1000 for *every* game (any multiple fits), while real player bases are 10M–50M: the spike measured **0/19 games within 2x** of SteamSpy owner bands. Community stats pages are also one-decimal and now login-gated (302). → **Remove S7 from the model.** Noise rejection ("is 0.4% meaningful?") uses **SteamSpy owner bands** instead (`game_player_estimates.method = 'steamspy_band'`). Confidence-interval and denominator-growth features are dropped.
- **S1 (conditional rarity) reorders across games, not within a game.** `gate = max%` is a per-game constant, so `pct/gate` is a monotonic transform: within-game rank displacement was exactly **0** (Spearman rho = 1.0000) for all 20 games. Pooled across games it displaces **96.4%** of achievements by >10 positions (rho = 0.9734). → S1 stays as a **cross-game normalization** only (a Layer-1 prior input and a per-game aggregate), **never** as a within-game difficulty sort. Within-game difficulty ordering must come from per-achievement signals (S2 velocity, S6 NLP, S9 playtime).
- **Percentages floor at `0.0`** (anything <0.05% is indistinguishable from zero, and from a broken achievement). Treat `0.0` as "≤0.05%, unknown", lower confidence, and do not rank within the zero group.

The original spike success criterion ("within-game conditional rarity moves >20% of achievements >10 positions") was mathematically unsatisfiable for any single-gate formula and is superseded by the cross-game metric above.

## D12 — Difficulty metric: ONE global, cross-game score (the USP)
- **One metric per achievement, identical logic for every game**, directly comparable across the whole catalogue. This is the differentiator: Steam only shows per-game unlock %, which is not comparable game-to-game.
- **Anchor:** the score reflects an achievement's position in the **corpus distribution** (rank among all achievements crawled), nudged by per-achievement signals (S6 NLP flags, positional index, achievement count, genre, completionist hours) and refined by corpus signals (S2 velocity, S9 playtime) as they mature.
- **Tiers:** four *absolute* global bands — **Bronze / Silver / Gold / Diamond** (Diamond = hardest). Same meaning in every game; not per-game relative tiers. Renaming the labels is a display-only change.
- **Evolving:** scoring is versioned (`scoring_version`); as coverage/data grow, scores are recomputed and achievements reclassified. Every score stores `evidence`; reclassification must be explainable and visible, never silent.
- **Coverage is the moat:** broader crawling directly improves the metric, so bootstrap-crawling popular games is valuable even with no users.
- Supersedes the "two-layer model with per-game Easy/Med/Hard tiers" framing. The two layers remain only as an implementation detail (prior = works with no corpus; calibration = uses the corpus) that combine into the single `final_difficulty`.
- **v2 (`2026-10-17-v2`, current) implementation:** the score is the corpus percentile of `global_pct` (hardest ≈ 100, easiest ≈ 0) **plus a bounded S6 NLP nudge of ±5**, and the tiers are fixed bands on that score: Bronze `[0,40)`, Silver `[40,70)`, Gold `[70,90)`, Diamond `[90,100]`. So the corpus still splits ~40/30/20/10 and the raw-% boundaries drift as coverage grows (intended). `prior_difficulty` = `nlp_prior * 100` (the corpus-independent Layer-1 prior, used as the fallback for games with no corpus data). S1 `conditional_rarity` and SteamSpy owner bands are stored and feed `confidence`/quick-wins. S6 needs `GetSchemaForGame` (display name + description), fetched per game and snapshotted. See Section 4 of `data_sources_and_signals.md`.
- **v1 (`2026-10-17-v1`):** score was the raw corpus percentile with no NLP nudge and `prior_difficulty == final_difficulty`.
- **S10 (community votes) removed (2026-10-17):** the metric is fully corpus-anchored, so user voting and the `achievement_votes` table are dropped from the plan. There is no vote widget.

## D13 — Games without Steam achievements are excluded (2026-10-17)
Some apps have no Steam achievements at all (e.g. Dota 2 `570`, Kerbal Space Program `220200`, Lethal Company `1966720` — their "achievements" are console-only or mods). For these, `GetGlobalAchievementPercentagesForApp` returns either **HTTP 403** or a **200 with an empty list**, and the schema/store/community sources also report nothing.

- **`games.total_achievements` is tri-state:** `> 0` = has achievements; `0` = confirmed no Steam achievements; `NULL` = not yet crawled. The collector writes `0` on both no-stats responses (403/404 and empty list).
- **Excluded from libraries:** `/api/library` hides `total_achievements = 0` games; `syncLibrary` skips inserting/re-queuing them and deletes any stale rows. `NULL` games stay visible until classified.
- **`pnpm prune-games`** (`apps/collector/src/prune.ts`) marks already-crawled no-stats games as `0` and drops their library rows. Applied 2026-10-17: 187 games marked, 175 library rows removed.
- **`achievement_votes` dropped** (migration `0002_little_quasimodo.sql`), completing the S10 removal.
