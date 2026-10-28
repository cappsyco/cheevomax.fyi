# IMPLEMENTATION GUIDANCE — NEXT STEPS

This document outlines the immediate next steps and practical considerations for the coding agent.

---

## IMMEDIATE ACTION (Week 1 Priority)

### The Collector Must Start Now

Everything in your architecture can be built later without loss — the dashboard, the recommender, the voting UI. **S2 (percentage velocity)** is the exception. Velocity is a derivative: it needs a time series, and a time series can only start when you start recording it. Every day you spend refining the schema is a day of history you can never backfill. If a game adds achievements next Tuesday and you aren't snapshotting, that event is invisible to you forever.

**Recommended sequence:**
1. Day 1 — Collector MVP (cron tick, `achievement_pct_history` writer, bootstrap seed) + monorepo scaffold
2. Day 2 — Validation spike (20-game test of conditional rarity + player count reconstruction, including S7 precision check) → **done, see results below**
3. Day 3 — Write spike verdict into docs with confirmed answers baked in

**Minimal viable collector** (cron tick — shared hosting has no long-running daemon, see `decisions.md` D2):

```python
# runs via cPanel cron every 10 minutes; exits when done
def tick():
    if lock_already_held():   # prevent overlapping ticks
        return
    budget = token_bucket.take(TICK_BUDGET)
    for appid in db.games_due(limit=budget):
        global_pct = steam_api.get_global_percentages(appid)
        db.save_history(appid, global_pct, timestamp.now())
        volatility = compute_volatility(appid)
        next_crawl = calculate_interval(volatility, user_count(appid))
        db.set_next_crawl(appid, next_crawl)
```

### Bootstrap Seed List

You need an initial set of appids to crawl before you have users:
- Use SteamSpy's top games by owner band
- Alternatively, start with a curated list of popular titles (100-500 games)
- As users log in, overlay their library apps onto the queue

---

## VALIDATION SPIKE — RESULTS (Day 2, complete)

Script: `apps/collector/src/spike.ts` → `pnpm --filter @cheevomax/collector spike`.
Run 2026-10-17 over the 20 highest-achievement games in the DB (3,739 pooled
achievements). Full verdict in `decisions.md` D11.

**S1 — conditional rarity: within-game is a no-op; cross-game is the value.**
- Within a game, `gate = max%` is a constant, so `pct/gate` is a monotonic
  transform: displacement was exactly **0** and Spearman rho **1.0000** for all
  20 games. The originally stated criterion (">20% of achievements move >10
  positions") is unsatisfiable for any single-gate formula.
- Pooled across games, S1 reorders hard: **96.4%** of achievements move >10
  positions (rho 0.9734).
- **Decision:** keep S1 as a cross-game normalisation (Layer-1 prior input,
  per-game aggregates). Do **not** use it to sort achievements within a game —
  use per-achievement signals for that (S6/S2/S9/positional index).

**S7 — player-count reconstruction: FAILED, dropped.**
- 0/19 games reconstructed within 2x of SteamSpy owner bands. The minimal
  consistent denominator was 681–992 for *every* game; real bands were 10M–50M.
- Root cause: Valve rounded `GetGlobalAchievementPercentagesForApp` percentages
  to one decimal in **July 2018** (previously ~16 digits, which the 2018 Glaiel
  technique required). Community stats pages are one-decimal and login-gated.
- **Decision:** drop S7. Noise rejection ("is 0.4% meaningful?") uses SteamSpy
  owner bands. Confidence-interval and denominator-growth features are dropped.

**Bonus finding:** percentages floor at `0.0`, so sub-0.05% achievements are
indistinguishable from each other and from broken ones. Treat `0.0` as
"≤0.05%, unknown" and lower the confidence.

---

## PHASE 1 FEATURES (Confirmed)

### Gate Rule
**Use "most-unlocked achievement"** as the global gate for conditional rarity. Log alternative candidates (story completion, tutorial) for future calibration. (Spike note: the choice of gate does not affect *within-game* ordering — every gate is a per-game constant; it only shifts cross-game normalization. See D11.)

### Community Voting Widget — REMOVED (2026-10-17)
Dropped. The metric is fully corpus-anchored (global % percentile + S6 NLP nudge), so no user votes are collected. See D12 / S10.

### Dashboard Sorting
Primary sort: proximity to 100% (1 - completion %)
Secondary sort: difficulty (highest difficulty first among ties)

---

## USER-LIBRARY-DIRECTED CRAWL FRONTIER — FAILURE MODES

You picked the right approach, but watch for:

### Cold Start Problem
A purely library-driven frontier collects nothing when you have no users. The bootstrap seed list solves this — the crawler walks popular games regardless of user activity. As your user base grows, user-derived games naturally dominate.

### It's a Queue, Not a Walk
Velocity requires repeated snapshots of the *same* appid over time. A one-shot traversal of a user's library gives you a single data point per game, which is useless for S2. So the frontier needs to be a priority queue with a revisit policy: every discovered appid gets a re-crawl interval, weighted by how many of your users own it and how volatile its percentages are.

---

## TECHNICAL DECISIONS — SEE `decisions.md`

All settled decisions (stack, hosting, MySQL/MariaDB, official-API-only, regex-first NLP, no public API, webapp-in-Week-1) live in `decisions.md`. Don't re-open them here.

One open item resolved in the spike:
- **Conditional rarity gate**: global rule (most-unlocked achievement); alternative candidates logged for later calibration. Resolved — gate choice is irrelevant to within-game order (D11); S1 is cross-game only.

UI guidance:
- **Difficulty score exposure**: show global tiers (**Bronze/Silver/Gold/Diamond**, one cross-game scale — see D12) with a "see methodology" link. Raw scores confuse casual users; tiers are actionable.

---

## ATTRIBUTION CHECKLIST

Display credits on the site footer or a dedicated page:

- [ ] "Data provided by Steam Web API" with link to Valve's terms
- [ ] "Owner estimates from SteamSpy" with credit to Sergey Galyonkin
- [ ] "Game metadata from IGDB" with link to Twitch Dev Agreement
- [ ] "Completion times from HowLongToBeat" (even if using community wrapper)
- [ ] "RetroAchievements progression model" if referencing their methodology

Missing attributions will get your project flagged as derivative rather than innovative.

---

## COMMON PITFALLS TO AVOID

1. **Don't build on unconfirmed APIs** — Exophase, TrueSteamAchievements, SteamHunters, SteamDB have no public APIs. Treat them as competitive benchmarks only.

2. **Don't ignore rate limits** — 100k/day sounds like a lot until you're crawling 1,000 games × 50 achievements × hourly snapshots. That's 50M calls/day. Cache aggressively.

3. **Don't promise certainty** — Every score should carry a confidence value. A brand-new game's difficulty estimate should read "estimated, low confidence" rather than a confident lie.

4. **Don't skip the validation spike** — If conditional rarity turns out to be a minor factor, you'd rather know in hour 8 than week 8.

5. **Don't forget GDPR** — Unlock timestamps are behavioral data tied to a real identity. Build export and deletion from day one.

---

## SUCCESS METRICS FOR PHASE 1 (engineering milestones, not marketing)

By the end of Phase 1 (weeks 1-4), you should have:

- [ ] Collector cron tick running on Krystal, producing `achievement_pct_history` rows daily
- [x] Validation spike verdict written (conditional rarity displacement + S7 precision confirmed or model pivoted) — **S7 dropped, S1 reframed, see D11**
- [x] Login working end-to-end; library and achievements syncing for your own account
- [x] Dashboard live with difficulty tiers (per-achievement signals; conditional rarity is cross-game only, see D11)
- [x] NLP prior (regex rules) integrated
- [x] Hidden-achievement descriptions backfilled from `steamcommunity.com` (D4 amendment)
- [ ] ~~Voting widget deployed, seeded from algorithmic scores~~ — **removed 2026-10-17 (D12)**
- [x] GDPR export + delete working (`GET /api/account/export`, `DELETE /api/account`)
- [x] Attribution footer live (Steam Web API + SteamSpy credit, methodology page)

User-count targets (e.g. "50 users") are a launch/marketing concern — track separately from the build.

---

## FINAL ADVICE

Start the collector on Day 1. Validate assumptions on Day 2. Iterate on Day 3. Spec documents are disposable — real data is the only thing that matters.
