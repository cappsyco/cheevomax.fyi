// Discover orchestration — shared by the collector warm-up script and the API.
//
// Pipeline:
//   1. Profile: gather tags for the user's 100%ed games (from steam_tags cache,
//      scraping any that are missing).
//   2. Seeds: "more like this" for those games -> candidate appids (cache them
//      too, since the call is a store-page scrape).
//   3. Resolve: fetch store details (name/icon/header) for new candidates and
//      upsert them into `games` with source='discover'.
//   4. Score: tag-taste similarity (recs/tagTaste) + achievement-text cosine
//      (recs/taste) where the candidate has been crawled, blended.

import { createHash } from 'node:crypto';
import {
  and,
  count,
  eq,
  gt,
  inArray,
  isNull,
  ne,
  notExists,
  notInArray,
  or,
  sql,
} from 'drizzle-orm';
import type { Db } from '../db/client';
import {
  achievementStats,
  crawlQueue,
  discoverBlacklist,
  discoverProfileBlacklist,
  discoverRefreshState,
  games,
  steamMoreLike,
  steamTags,
  userAchievements,
  userGameProgress,
} from '../db/schema';
import type { StoreClient } from '../steam/store';
import type { StoreTagsClient } from '../steam/store-tags';
import { parseReviewSummary, reviewMeetsMinimum } from '../steam/store-tags';
import { scoreTagTaste } from './tagTaste';
import { buildGameDoc, buildIdf, tasteScores, weightDocs } from './taste';

const TAGS_MAX_AGE_MS = 90 * 24 * 60 * 60 * 1000;

/** How many "more like this" pages to read per completed game. */
export const SEEDS_PER_PROFILE_GAME = 1;

export interface DiscoverDeps {
  db: Db;
  store: StoreClient;
  storeTags: StoreTagsClient;
  /** Caps total store-page tag scrapes in one call. */
  tagBudget: number;
  /** Caps how many candidate appids are seeded (highest-consensus first). */
  maxCandidates: number;
}

export interface DiscoverProgress {
  profileGames: number;
  candidateAppids: number;
  tagsFetched: number;
  tagsCached: number;
  resolved: number;
  /** True when the profile was unchanged and the cached refresh is still fresh. */
  skipped: boolean;
}

/** Store-page scrapes left for one refresh; tags and "more like this" share it. */
interface ScrapeBudget {
  remaining: number;
}

function parseIdList(cell: string): number[] {
  return cell
    .split(',')
    .map((s) => Number(s))
    .filter((n) => Number.isInteger(n) && n > 0);
}

/**
 * Split a comma-separated tag cell back into an array. Steam tags may contain
 * commas? They do not today, but we store with ", " so a single split is safe.
 */
export function parseTagCell(cell: string | null): string[] {
  if (!cell) return [];
  return cell
    .split(', ')
    .map((t) => t.trim())
    .filter((t) => t.length > 0);
}

function serializeTags(tags: string[]): string {
  return tags.join(', ');
}

/** Total store-appids we have cached tags for. */
export async function cachedTagCount(db: Db): Promise<number> {
  return (await db.select({ n: count() }).from(steamTags))[0]?.n ?? 0;
}

/**
 * Cached tags for the given appids. `freshSince` drops rows fetched before that
 * time, so callers that refresh can treat them as missing; ranking reads pass
 * nothing and use whatever is cached.
 */
async function tagsFor(
  db: Db,
  appids: number[],
  freshSince?: number,
): Promise<Map<number, string[]>> {
  if (appids.length === 0) return new Map();
  const rows = await db
    .select({ appid: steamTags.appid, tags: steamTags.tags })
    .from(steamTags)
    .where(
      and(
        inArray(steamTags.appid, appids),
        freshSince === undefined ? undefined : gt(steamTags.fetchedAt, freshSince),
      ),
    );
  return new Map(rows.map((r) => [r.appid, parseTagCell(r.tags)]));
}

/**
 * Fetch tags for the given appids, using the cache and scraping (and caching)
 * anything missing or older than TAGS_MAX_AGE_MS. Failed scrapes are not cached.
 */
async function ensureTags(
  deps: DiscoverDeps,
  appids: number[],
  budget: ScrapeBudget,
): Promise<{ tags: Map<number, string[]>; fetched: number; cached: number }> {
  const unique = [...new Set(appids)];
  const cached = await tagsFor(deps.db, unique, Date.now() - TAGS_MAX_AGE_MS);
  const missing = unique.filter((id) => !cached.has(id));
  let fetched = 0;

  for (const appid of missing) {
    if (budget.remaining <= 0) break;
    budget.remaining -= 1;
    fetched += 1;
    let tags: string[];
    try {
      tags = await deps.storeTags.getTags(appid);
    } catch {
      // Transient failure: leave uncached so the next refresh retries it.
      continue;
    }
    const now = Date.now();
    await deps.db
      .insert(steamTags)
      .values({ appid, tags: serializeTags(tags), fetchedAt: now })
      .onDuplicateKeyUpdate({ set: { tags: serializeTags(tags), fetchedAt: now } });
    cached.set(appid, tags);
  }

  return { tags: cached, fetched, cached: cached.size - fetched };
}

async function moreLikeFor(
  db: Db,
  appids: number[],
  freshSince: number,
): Promise<Map<number, number[]>> {
  if (appids.length === 0) return new Map();
  const rows = await db
    .select({ appid: steamMoreLike.appid, candidates: steamMoreLike.candidates })
    .from(steamMoreLike)
    .where(and(inArray(steamMoreLike.appid, appids), gt(steamMoreLike.fetchedAt, freshSince)));
  return new Map(rows.map((r) => [r.appid, parseIdList(r.candidates)]));
}

/**
 * Completed (100%ed) games for a user, with their tag vectors. Games are
 * considered complete when every achievement in `user_achievements` is
 * unlocked — same predicate the Next 100% endpoint uses.
 */
export async function completedGames(db: Db, userId: number): Promise<number[]> {
  const rows = await db
    .select({ appid: userAchievements.appid })
    .from(userAchievements)
    .where(eq(userAchievements.userId, userId))
    .groupBy(userAchievements.appid)
    .having(and(sql`count(*) > 0`, sql`sum(${userAchievements.unlocked}) = count(*)`));
  return rows.map((r) => r.appid);
}

/**
 * Seed candidate appids from "more like this" for each profile game, excluding
 * games the user owns. A candidate recommended by many of the user's completed
 * games (consensus) is a stronger signal than one recommended by a single
 * obscure title, so we return them ordered by that count and keep at most
 * `maxCandidates`.
 */
async function seedCandidates(
  deps: DiscoverDeps,
  profileAppids: number[],
  ownedAppids: Set<number>,
  maxCandidates: number,
  budget: ScrapeBudget,
): Promise<number[]> {
  const cachedMoreLike = await moreLikeFor(deps.db, profileAppids, Date.now() - TAGS_MAX_AGE_MS);
  const votes = new Map<number, number>();
  for (const appid of profileAppids) {
    let more = cachedMoreLike.get(appid);
    if (!more) {
      if (budget.remaining <= 0) continue;
      budget.remaining -= 1;
      try {
        more = await deps.storeTags.getMoreLike(appid);
      } catch {
        continue;
      }
      const now = Date.now();
      const cell = more.join(',');
      await deps.db
        .insert(steamMoreLike)
        .values({ appid, candidates: cell, fetchedAt: now })
        .onDuplicateKeyUpdate({ set: { candidates: cell, fetchedAt: now } });
    }
    for (const candidate of more) {
      if (candidate === appid || ownedAppids.has(candidate)) continue;
      votes.set(candidate, (votes.get(candidate) ?? 0) + 1);
    }
  }
  return [...votes.entries()]
    .sort((a, b) => b[1] - a[1] || a[0] - b[0])
    .slice(0, maxCandidates)
    .map(([appid]) => appid);
}

/**
 * Ensure `games` rows exist for candidate appids (name/header/icon from the
 * store API) so Discover can render them and they reuse existing plumbing.
 * Games the store reports as having no Steam Achievements are skipped and
 * recorded as `total_achievements = 0` (the "confirmed none" convention) so
 * they are excluded from ranking and never re-resolved.
 * Demos, unreleased (coming soon), and games below "Mostly Positive" are
 * also excluded.
 *
 * Returns the appids that are viable candidates (have achievements).
 * The comma-list appdetails endpoint is unreliable (returns unparseable
 * bodies), so we fetch per appid with modest concurrency.
 */
async function resolveCandidates(
  deps: DiscoverDeps,
  candidates: number[],
  force = false,
): Promise<number[]> {
  if (candidates.length === 0) return [];
  const existing = await deps.db
    .select({
      appid: games.appid,
      total: games.totalAchievements,
      name: games.name,
      source: games.source,
    })
    .from(games)
    .where(inArray(games.appid, candidates));
  // Rows owned by library sync (or pre-dating the source column) must never be
  // rewritten or deleted by a discover refresh, or their achievement counts break.
  const foreign = new Set(existing.filter((r) => r.source !== 'discover').map((r) => r.appid));
  candidates = candidates.filter((id) => !foreign.has(id));
  const known = new Set(existing.map((r) => r.appid));
  // A forced refresh re-validates rows we already cached, so stale entries
  // (e.g. an unreleased game that has now launched, or vice versa) get fixed.
  const missing = force ? candidates : candidates.filter((id) => !known.has(id));
  // Previously-resolved rows with 0 achievements are permanently excluded.
  const viableKnown = force
    ? []
    : existing
        .filter((r) => {
          if (foreign.has(r.appid)) return false;
          if (r.total === 0) return false;
          const name = r.name?.toLowerCase() ?? '';
          if (name.includes(' demo')) return false;
          if (name.endsWith('demo')) return false;
          return r.total === null || (r.total ?? 0) > 0;
        })
        .map((r) => r.appid);

  const now = Date.now();
  const viable: number[] = [...viableKnown];
  const rejected: number[] = [];
  const CONCURRENCY = 4;

  for (let i = 0; i < missing.length; i += CONCURRENCY) {
    const chunk = missing.slice(i, i + CONCURRENCY);
    const results = await Promise.all(
      chunk.map(async (appid) => {
        try {
          const details = await deps.store.getAppDetails(appid);
          if (!details) return { appid, details: null };
          if (details.comingSoon) return { appid, details: null };
          if (details.type === 'demo') return { appid, details: null };
          let reviewSummary: string | null = null;
          try {
            const html = await deps.storeTags.getStorePageHtml(appid);
            reviewSummary = html ? parseReviewSummary(html) : null;
          } catch {
            reviewSummary = null;
          }
          if (!reviewMeetsMinimum(reviewSummary)) return { appid, details: null };
          return { appid, details };
        } catch {
          return { appid, details: null };
        }
      }),
    );
    for (const { appid, details } of results) {
      if (!details) {
        if (force) rejected.push(appid);
        continue;
      }
      const hasAchievements = details.hasAchievements;
      await deps.db
        .insert(games)
        .values({
          appid: details.appid,
          name: details.name,
          headerImage: details.headerImage ?? '',
          iconUrl: null,
          releaseDate: details.releaseDate,
          genre: details.genres.join(', ') || null,
          // 0 = confirmed no achievements (excluded); null = unknown, will be
          // confirmed by the collector crawl for games we end up scoring.
          totalAchievements: hasAchievements ? null : 0,
          source: 'discover',
          createdAt: now,
          updatedAt: now,
        })
        .onDuplicateKeyUpdate({
          set: {
            name: details.name,
            totalAchievements: hasAchievements ? null : 0,
            updatedAt: now,
          },
        });
      if (hasAchievements) viable.push(details.appid);
      else rejected.push(appid);
    }
  }
  // A forced refresh drops rows that no longer qualify so they stop showing up.
  // Rows still referenced by crawl_queue cannot be deleted (foreign key), and
  // they are not discover-only rows anyway, so they are left in place.
  if (force && rejected.length > 0) {
    await deps.db
      .delete(games)
      .where(
        and(
          inArray(games.appid, rejected),
          eq(games.source, 'discover'),
          notExists(
            deps.db
              .select({ appid: crawlQueue.appid })
              .from(crawlQueue)
              .where(eq(crawlQueue.appid, games.appid)),
          ),
        ),
      );
  }
  return viable;
}

/**
 * A refresh is only worth repeating when the profile (completed, un-hidden
 * games) changes or the cached result is older than this.
 */
export const DISCOVER_REFRESH_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/** Stable digest of the profile appids a refresh was computed from. */
export function profileFingerprint(appids: number[]): string {
  return createHash('sha256')
    .update([...new Set(appids)].sort((a, b) => a - b).join(','))
    .digest('hex');
}

/**
 * Warm the cache for a user: ensure tags for completed games, seed candidates
 * from "more like this", resolve their store rows, and cache their tags. Safe
 * to run repeatedly (idempotent upserts); the tag budget bounds fresh scrapes.
 *
 * Skips the work when the last completed refresh used the same profile and is
 * within DISCOVER_REFRESH_TTL_MS, unless `force` is set.
 */
export async function refreshDiscover(
  deps: DiscoverDeps,
  userId: number,
  force = false,
): Promise<DiscoverProgress> {
  let profileAppids = await completedGames(deps.db, userId);

  const profileBlacklistRows = await deps.db
    .select({ appid: discoverProfileBlacklist.appid })
    .from(discoverProfileBlacklist)
    .where(eq(discoverProfileBlacklist.userId, userId));
  if (profileBlacklistRows.length > 0) {
    const blocked = new Set(profileBlacklistRows.map((r) => r.appid));
    profileAppids = profileAppids.filter((id) => !blocked.has(id));
  }

  const fingerprint = profileFingerprint(profileAppids);
  if (!force) {
    const [state] = await deps.db
      .select()
      .from(discoverRefreshState)
      .where(eq(discoverRefreshState.userId, userId))
      .limit(1);
    if (
      state &&
      state.profileFingerprint === fingerprint &&
      Date.now() - state.refreshedAt < DISCOVER_REFRESH_TTL_MS
    ) {
      return {
        profileGames: profileAppids.length,
        candidateAppids: 0,
        tagsFetched: 0,
        tagsCached: 0,
        resolved: 0,
        skipped: true,
      };
    }
  }

  const ownedRows = await deps.db
    .select({ appid: userGameProgress.appid })
    .from(userGameProgress)
    .where(eq(userGameProgress.userId, userId));
  const owned = new Set(ownedRows.map((r) => r.appid));

  const budget: ScrapeBudget = { remaining: deps.tagBudget };
  const profileTags = await ensureTags(deps, profileAppids, budget);
  const candidates = await seedCandidates(deps, profileAppids, owned, deps.maxCandidates, budget);
  const viable = await resolveCandidates(deps, candidates, force);
  const candidateTags = await ensureTags(deps, viable, budget);

  const tagsComplete =
    profileTags.tags.size >= profileAppids.length && candidateTags.tags.size >= viable.length;
  if (budget.remaining > 0 && tagsComplete) {
    const now = Date.now();
    await deps.db
      .insert(discoverRefreshState)
      .values({ userId, profileFingerprint: fingerprint, refreshedAt: now })
      .onDuplicateKeyUpdate({
        set: { profileFingerprint: fingerprint, refreshedAt: now },
      });
  }

  return {
    profileGames: profileAppids.length,
    candidateAppids: viable.length,
    tagsFetched: profileTags.fetched + candidateTags.fetched,
    tagsCached: profileTags.cached + candidateTags.cached,
    resolved: viable.length,
    skipped: false,
  };
}

export interface DiscoverResult {
  appid: number;
  name: string;
  headerUrl: string;
  iconUrl: string | null;
  releaseDate: string | null;
  tagScore: number;
  textScore: number | null;
  score: number;
  becauseAppid: number;
  becauseName: string;
  tags: string[];
}

const TEXT_BLEND = 0.3;

/**
 * Rank unowned discover candidates against a user's completed-game taste.
 * Reads only cached data (run refreshDiscover first / via the warm-up script).
 */
export async function discoverFor(db: Db, userId: number, limit = 60): Promise<DiscoverResult[]> {
  let profileAppids = await completedGames(db, userId);
  if (profileAppids.length === 0) return [];

  const profileBlacklistRows = await db
    .select({ appid: discoverProfileBlacklist.appid })
    .from(discoverProfileBlacklist)
    .where(eq(discoverProfileBlacklist.userId, userId));
  if (profileBlacklistRows.length > 0) {
    const blocked = new Set(profileBlacklistRows.map((r) => r.appid));
    profileAppids = profileAppids.filter((id) => !blocked.has(id));
  }
  if (profileAppids.length === 0) return [];

  const ownedRows = await db
    .select({ appid: userGameProgress.appid })
    .from(userGameProgress)
    .where(eq(userGameProgress.userId, userId));
  const owned = ownedRows.map((r) => r.appid);

  const blacklistedRows = await db
    .select({ appid: discoverBlacklist.appid })
    .from(discoverBlacklist)
    .where(eq(discoverBlacklist.userId, userId));
  const blacklisted = new Set(blacklistedRows.map((r) => r.appid));

  const profileTags = await tagsFor(db, profileAppids);

  const candidateRows = await db
    .select({
      appid: games.appid,
      name: games.name,
      headerImage: games.headerImage,
      iconUrl: games.iconUrl,
      releaseDate: games.releaseDate,
    })
    .from(games)
    .where(
      and(
        eq(games.source, 'discover'),
        // Exclude games confirmed to have no achievements (0); NULL = unknown.
        or(isNull(games.totalAchievements), ne(games.totalAchievements, 0)),
        // Skip demos/unreleased that may have been cached before filters existed.
        sql`${games.name} IS NULL OR (${games.name} NOT LIKE '% Demo' AND ${games.name} NOT LIKE '%demo')`,
        owned.length > 0 ? notInArray(games.appid, owned) : undefined,
      ),
    );

  const candidateAppids = candidateRows.map((r) => r.appid).filter((id) => !blacklisted.has(id));
  if (candidateAppids.length === 0) return [];

  const candidateTags = await tagsFor(db, candidateAppids);

  const profileMap = new Map(
    profileAppids
      .map((id) => [id, profileTags.get(id) ?? []] as const)
      .filter(([, tags]) => tags.length > 0),
  );
  const candidateMap = new Map(
    candidateAppids
      .map((id) => [id, candidateTags.get(id) ?? []] as const)
      .filter(([, tags]) => tags.length > 0),
  );
  if (profileMap.size === 0 || candidateMap.size === 0) return [];

  const tagMatches = scoreTagTaste({ profile: profileMap, candidates: candidateMap });
  if (tagMatches.length === 0) return [];

  const nameByAppid = new Map<number, string>();
  const gameByAppid = new Map<number, (typeof candidateRows)[number]>();
  for (const row of candidateRows) {
    nameByAppid.set(row.appid, row.name ?? `App ${row.appid}`);
    gameByAppid.set(row.appid, row);
  }
  const allProfileRows = await db
    .select({ appid: games.appid, name: games.name })
    .from(games)
    .where(inArray(games.appid, [...profileMap.keys()]));
  for (const row of allProfileRows) {
    nameByAppid.set(row.appid, row.name ?? `App ${row.appid}`);
  }

  const textScores = await achievementTextScores(db, userId, profileAppids, [
    ...candidateMap.keys(),
  ]);

  const out: DiscoverResult[] = [];
  for (const match of tagMatches) {
    const row = gameByAppid.get(match.appid);
    if (!row) continue;
    const textScore = textScores.get(match.appid) ?? null;
    const score =
      textScore === null ? match.score : (1 - TEXT_BLEND) * match.score + TEXT_BLEND * textScore;
    out.push({
      appid: match.appid,
      name: row.name ?? `App ${match.appid}`,
      headerUrl:
        row.headerImage && row.headerImage.length > 0
          ? row.headerImage
          : `https://cdn.cloudflare.steamstatic.com/steam/apps/${match.appid}/header.jpg`,
      iconUrl: row.iconUrl ?? null,
      releaseDate: row.releaseDate ?? null,
      tagScore: match.score,
      textScore,
      score,
      becauseAppid: match.becauseAppid,
      becauseName: nameByAppid.get(match.becauseAppid) ?? `App ${match.becauseAppid}`,
      tags: (candidateTags.get(match.appid) ?? []).slice(0, 6),
    });
  }
  out.sort((a, b) => b.score - a.score);
  return out.slice(0, limit);
}

/** Achievement-text cosine for candidates that have been crawled/scored. */
async function achievementTextScores(
  db: Db,
  userId: number,
  profileAppids: number[],
  candidateAppids: number[],
): Promise<Map<number, number>> {
  const texts = await db
    .select({
      appid: userAchievements.appid,
      unlocked: userAchievements.unlocked,
      displayName: achievementStats.displayName,
      description: achievementStats.description,
    })
    .from(userAchievements)
    .innerJoin(
      achievementStats,
      and(
        eq(achievementStats.appid, userAchievements.appid),
        eq(achievementStats.achievementApiName, userAchievements.achievementApiName),
      ),
    )
    .where(
      and(
        eq(userAchievements.userId, userId),
        inArray(userAchievements.appid, [...profileAppids, ...candidateAppids]),
      ),
    );

  const byGame = new Map<number, { total: number; unlocked: number; texts: string[] }>();
  for (const r of texts) {
    let a = byGame.get(r.appid);
    if (!a) {
      a = { total: 0, unlocked: 0, texts: [] };
      byGame.set(r.appid, a);
    }
    a.total += 1;
    if (r.unlocked) a.unlocked += 1;
    a.texts.push(r.displayName ?? '', r.description ?? '');
  }

  const docs = [...byGame.entries()].map(([appid, a]) => buildGameDoc(appid, a.texts));
  const idf = buildIdf(docs);
  const docByAppid = new Map(docs.map((d) => [d.appid, d]));
  const profile = weightDocs(
    profileAppids
      .map((id) => docByAppid.get(id))
      .filter((d): d is NonNullable<typeof d> => d !== undefined),
    idf,
  );
  const candidates = weightDocs(
    candidateAppids
      .map((id) => docByAppid.get(id))
      .filter((d): d is NonNullable<typeof d> => d !== undefined),
    idf,
  );
  return tasteScores(profile, candidates).scores;
}

export { TAGS_MAX_AGE_MS };
