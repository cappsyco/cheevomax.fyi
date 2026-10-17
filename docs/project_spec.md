# Steam Achievement Tracker — Project Specification

## Project Overview

Build a web application that tracks Steam achievement completion and identifies "easy" achievements using enhanced difficulty scoring beyond raw unlock percentages.

### Core Innovation

Traditional achievement tracking shows completion %. Your innovation: **difficulty scoring that accounts for recency bias**. A 15% unlock rate might mean:
- Hard achievement (traditional view)
- Achievement was added 2 months ago to a 10-year-old game (your insight)

Since Steam doesn't expose "date achievement was added," you'll build a **proxy metric system** using velocity, conditional rarity, and temporal analysis. (Note: conditional rarity normalises *across* games — it cannot reorder achievements within a game; see `decisions.md` D11.)

---

## Core Features

### 1. Authentication & Data Collection
- **Steam OpenID 2.0** for login (Steam does not use OAuth2; there are no scopes)
- Store the user's Steam ID from the OpenID response
- Data visibility is governed by the user's Steam profile privacy settings — handle private/partial profiles gracefully

### 2. Library Tracking Dashboard
- Display all owned games sorted by achievement completion percentage
- Two view modes:
  - **100% Completed**: Games with full achievement completion
  - **In Progress**: Games with partial completion, sorted by proximity to 100%
- Each game card shows:
  - Game title & icon
  - Total achievements vs unlocked count
  - Completion percentage
  - Total playtime (from `GetOwnedGames`)
  - Estimated time to completion (if calculable)

### 3. Enhanced Difficulty Scoring System (KEY FEATURE)

#### Problem Statement
Steam displays achievement unlock rates (e.g., "15% of players"), but this has limitations:
- New achievements added recently show artificially low percentages
- No distinction between "hard" and "recently added"
- Players can't identify quick wins efficiently

#### Solution Architecture
Build a composite difficulty score using these proxy metrics:

**Primary Signals (Available via API):**
| Signal | API Endpoint | How It Works |
|--------|--------------|--------------|
| Global unlock percentage | `GetGlobalAchievementPercentagesForApp` | Traditional difficulty indicator |
| User unlock timestamp | `GetPlayerAchievements` | Compare when user unlocked vs game release |
| Average player unlock time | Aggregate from community data | How quickly do most players unlock this? |
| Achievement chain position | `GetSchemaForGame` + dependency analysis | Prerequisite achievements indicate progression |

**Secondary Signals (Derived):**
| Signal | Calculation | Purpose |
|--------|-------------|---------|
| Unlock velocity | `(100% - current%) / game_age_in_years` | Normalizes for game age |
| Early-game likelihood | Position in achievement list + common patterns | First 20 achievements often easier |
| Playtime correlation | Cross-reference user's playtime vs global avg | High playtime + low % = likely hard |

#### Scoring Formula (DRAFT — SUPERSEDED, DO NOT IMPLEMENT)

**SUPERSEDED:** This single-formula draft is kept for history only. The two-layer
scoring architecture (intrinsic prior + empirical calibration, with explicit
confidence) in `data_sources_and_signals.md` Section 4 replaces it and is the
authoritative design.

```javascript
// historical draft — not the implementation target
difficultyScore = (
  (globalUnlockRateWeight * (1 - globalUnlockPercentage)) +
  (recencyBiasWeight * achievementRecencyFactor) +
  (progressionWeight * chainPositionFactor)
) * 100  // Scale to 0-100 where higher = harder
```

**Important Note:** Since Steam API doesn't provide "date achievement was added," you'll need to:
1. **Option A (Simple):** Poll popular games periodically to build a historical database
2. **Option B (Proxy):** Use player unlock timestamps from your users as a sample dataset
3. **Option C (Hybrid):** Combine both - build cumulative knowledge over time

### 4. Achievement Recommendations Engine
- For incomplete games: surface achievements ranked by "easiest first"
- For unowned games: show games with high 100% completion rates in user's library genre
- Filter by:
  - Estimated time investment (low/medium/high)
  - Difficulty tier (Bronze/Silver/Gold/Diamond — one cross-game scale, see D12)
  - Playstyle preference (completionist/collector/story-focused)

### 5. ~~Community Voting~~ REMOVED (2026-10-17)
Dropped. Difficulty is derived entirely from the corpus (global % percentile + S6 NLP nudge); we collect no user votes. The moat is the accumulated percentage history, not vote data. See D12 / S10.

---

## Technical Stack Requirements

**Decided (see `decisions.md`):** TypeScript monorepo on pnpm workspaces, deployed to Krystal shared hosting (cPanel Passenger). Full rationale in the decisions log.

### Monorepo layout
```
apps/api        Fastify HTTP server (auth, dashboard API, serves built web app)
apps/collector  Cron-tick worker (no long-running daemon — shared hosting constraint)
apps/web        React + Vite + Tailwind (static build)
packages/shared Types + scoring logic shared by api and collector
```

### Backend
- **Runtime**: Node.js + TypeScript (Fastify)
- **Authentication**: Steam OpenID 2.0 (via the `openid` package or equivalent; verify responses against steamcommunity.com/openid/login)
- **API Integration**: official Steam Web API only (free key from https://steamcommunity.com/dev)
- **Database**: MySQL/MariaDB provided by cPanel, accessed asynchronously via Drizzle ORM and `mysql2`
  - Store: user profiles, cached achievement data, difficulty scores
  - Checked-in MySQL migrations are applied at API startup

### Frontend
- **Framework**: React (Vite)
- **UI**: Tailwind CSS
- **Charts**: Recharts

### External APIs
| API | Purpose | Notes |
|-----|---------|-------|
| Steam Web API (official) | User achievements, global stats, game schema, news | All fetches through one budgeted queue; do not rely on folklore rate-limit figures |
| Steam Store API (unofficial) | Release date, genres, images | Cache hard, throttle politely |
| SteamSpy | Bootstrap seed list, owner-band sanity checks | Verify playtime fields before use (may be zeroed) |

---

## API Endpoints to Implement

### Required Steam API Calls (official Valve Web API only)

All endpoints on `api.steampowered.com`. Third-party wrappers (e.g. steamapis.com) are NOT depended on — see `decisions.md` D4.

```
1. GET http://api.steampowered.com/ISteamUserStats/GetPlayerAchievements/v1/
     ?key={key}&steamid={steamid}&appid={appid}
   - Returns: apiname, achieved, unlocktime (epoch seconds) per achievement

2. GET http://api.steampowered.com/ISteamUserStats/GetGlobalAchievementPercentagesForApp/v2/
     ?gameid={appid}
   - Returns: global unlock percentages (no key required)

3. GET http://api.steampowered.com/ISteamUserStats/GetSchemaForGame/v2/
     ?key={key}&appid={appid}
   - Returns: achievement metadata (names, descriptions, icons)

4. GET http://api.steampowered.com/IPlayerService/GetOwnedGames/v1/
     ?key={key}&steamid={steamid}&include_appinfo=1&include_playtime_forever=1
   - Returns: owned games with playtime

5. GET http://api.steampowered.com/ISteamNews/GetNewsForApp/v2/
     ?appid={appid}&count=20&maxlength=300&format=json
   - Returns: patch notes (powers S5 patch-note mining)
```

### Rate Limiting Strategy
- Treat the real limit as unknown — assume far below the folklore "~100k/day"
- All Steam fetches go through a single budgeted queue with a token bucket
- Cache global achievement data per game (revisit interval via priority queue)
- Batch user achievement requests where possible
- Implement exponential backoff for API failures

---

## Database Schema

**Reference only — written in Postgres dialect.** Implementation uses MySQL/MariaDB via Drizzle; the Drizzle models are the source of truth. Translate types: `NUMERIC` → `DOUBLE` (the S7 precision rationale is obsolete — Valve rounds percentages to one decimal, see `decisions.md` D11), `TIMESTAMPTZ` → epoch-millisecond `BIGINT`, arrays → JSON text. Extended schema in `data_sources_and_signals.md` Section 5 applies (same translation note).

```sql
-- Users
CREATE TABLE users (
  id SERIAL PRIMARY KEY,
  steam_id VARCHAR(64) UNIQUE NOT NULL,
  username VARCHAR(128),
  avatar_url TEXT,
  created_at TIMESTAMP DEFAULT NOW()
);

-- Games (cached metadata)
CREATE TABLE games (
  appid INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  release_date DATE,
  icon_url TEXT,
  total_achievements INTEGER
);

-- User Game Progress
CREATE TABLE user_game_progress (
  id SERIAL PRIMARY KEY,
  user_id INTEGER REFERENCES users(id),
  appid INTEGER REFERENCES games(appid),
  unlocked_count INTEGER DEFAULT 0,
  total_count INTEGER,
  playtime_minutes INTEGER,
  last_synced TIMESTAMP,
  UNIQUE(user_id, appid)
);

-- Achievement Data (for difficulty scoring)
CREATE TABLE achievement_stats (
  id SERIAL PRIMARY KEY,
  appid INTEGER REFERENCES games(appid),
  achievement_api_name VARCHAR(128),
  display_name TEXT,
  description TEXT,
  global_unlock_percentage DECIMAL(5,2),
  avg_unlock_time_days INTEGER,  -- Days after game release when typically unlocked
  difficulty_score DECIMAL(5,2), -- Your calculated score
  last_updated TIMESTAMP
);

-- User Achievement Records
CREATE TABLE user_achievements (
  id SERIAL PRIMARY KEY,
  user_id INTEGER REFERENCES users(id),
  appid INTEGER REFERENCES games(appid),
  achievement_api_name VARCHAR(128),
  unlocked BOOLEAN DEFAULT FALSE,
  unlocked_at TIMESTAMP,
  UNIQUE(user_id, appid, achievement_api_name)
);
```

---

## MVP Scope (Phase 1)

**SUPERSEDED:** The authoritative build order is Section 6 of `data_sources_and_signals.md` (kept current with `decisions.md`). The week breakdown below is historical.

Build in this priority order:

### Week 1-2: Foundation
- [ ] Steam OAuth integration
- [ ] Fetch and cache owned games + basic achievement data
- [ ] Display dashboard with completion % sorting

### Week 3-4: Enhancement
- [ ] Integrate global achievement percentages
- [ ] Calculate and store difficulty scores (basic version using unlock % only)
- [ ] Add filtering and sorting by difficulty

### Week 5-6: Intelligence
- [ ] Build recommendation engine (easiest achievements first)
- [ ] Implement temporal analysis (track user unlock timestamps over time)
- [ ] Create "quick wins" dashboard

### Week 7+: Polish
- [ ] Advanced difficulty scoring (with accumulated data)
- [ ] Social features (friends comparison, leaderboards)
- [ ] Export/import backup functionality

---

## Known Limitations & Mitigations

| Limitation | Impact | Mitigation |
|------------|--------|------------|
| No "achievement added date" | Can't detect recency bias directly | Build historical database via periodic polling |
| Steam API rate limits | Slow initial load for large libraries | Aggressive caching, lazy loading |
| Private profiles | Some users inaccessible | Gracefully handle, show partial data |
| Games without achievements | N/A | Filter out in queries |
| Dynamic achievement updates | Scores become stale | Schedule regular recalculation jobs |

---

## Success Metrics

- **Accuracy**: Difficulty scores correlate with user-reported ease (survey mechanism)
- **Performance**: Page loads < 3s for average 200-game library
- **Coverage**: Support 95%+ of Steam games with achievements
- **Adoption**: Return user rate > 40% monthly

---

## Security Considerations

- Never expose Steam API key client-side
- Sanitize all user-generated content
- Implement CSRF protection for authenticated routes
- Rate limit API endpoint usage per user
- GDPR-compliant data handling (user data export/deletion)

---

## Future Enhancements (Post-MVP)

1. **Machine Learning Model**: Train on user behavior patterns to predict achievement difficulty
2. ~~**Community Input**: Allow users to vote/report achievement difficulty~~ — **removed (2026-10-17, D12); the metric is fully corpus-anchored.**
3. **Time Estimates**: Predict hours needed for remaining achievements
4. **Multi-Platform**: Extend to Epic Games, GOG, Xbox if APIs permit
5. **Mobile App**: Native iOS/Android applications
6. **Browser Extension**: Overlay on Steam store pages showing achievement difficulty

---

## References & Resources

- Steam Web API Documentation: https://steamcommunity.com/dev
- Steamworks Partner Portal: https://partner.steamgames.com/doc/webapi
- Steam Achievements Guide: https://partner.steamgames.com/doc/features/achievements
- Example Project: steam_achievement_tracker (GitHub)
