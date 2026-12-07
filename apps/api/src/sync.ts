import { randomUUID } from 'node:crypto';
import { and, count, eq, gt, inArray, sql } from 'drizzle-orm';
import {
  enqueueGames,
  achievementStats,
  classifyAchievement,
  games,
  librarySyncJobs,
  SteamHttpError,
  type CommunityAchievement,
  type CommunityClient,
  type StoreClient,
  userAchievements,
  userGameProgress,
  type Db,
  type SteamAchievementSchema,
  type SteamClient,
  type SteamPlayerAchievement,
} from '@cheevomax/shared';

const JOB_TTL_MS = 24 * 60 * 60 * 1000;

/** A game unchanged in playtime is still re-checked once its last check is this old. */
const RECHECK_AFTER_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * `delta` re-checks only games whose playtime changed, are new to the library,
 * or were last checked more than RECHECK_AFTER_MS ago. `full` re-checks every
 * owned game that may have achievements.
 */
export type SyncMode = 'delta' | 'full';

export interface SyncProgress {
  jobId: string;
  owned: number;
  total: number;
  processed: number;
  withAchievements: number;
  unavailable: number;
  failed: number;
  skipped: number;
  complete: boolean;
}

function toProgress(job: typeof librarySyncJobs.$inferSelect): SyncProgress {
  return {
    jobId: job.jobId,
    owned: job.owned,
    total: job.total,
    processed: job.processed,
    withAchievements: job.withAchievements,
    unavailable: job.unavailable,
    failed: job.failed,
    skipped: job.skipped,
    complete: job.complete === 1,
  };
}

export async function getCurrentLibrarySync(
  db: Db,
  userId: number,
): Promise<SyncProgress | null> {
  const [job] = await db.select()
    .from(librarySyncJobs)
    .where(
      and(
        eq(librarySyncJobs.userId, userId),
        eq(librarySyncJobs.complete, 0),
        gt(librarySyncJobs.updatedAt, Date.now() - JOB_TTL_MS),
      ),
    )
    .orderBy(sql`${librarySyncJobs.updatedAt} DESC`)
    .limit(1);
  return job ? toProgress(job) : null;
}

async function removeUserGame(db: Db, userId: number, appid: number): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.delete(userAchievements)
      .where(
        and(
          eq(userAchievements.userId, userId),
          eq(userAchievements.appid, appid),
        ),
      );
    await tx.delete(userGameProgress)
      .where(
        and(
          eq(userGameProgress.userId, userId),
          eq(userGameProgress.appid, appid),
        ),
      );
  });
}

export function needsRecheck(
  progress: { playtimeMinutes: number | null; lastSynced: number | null } | undefined,
  playtimeMinutes: number,
  now: number,
): boolean {
  if (!progress) return true;
  if (progress.playtimeMinutes !== playtimeMinutes) return true;
  return progress.lastSynced == null || progress.lastSynced < now - RECHECK_AFTER_MS;
}

/**
 * Create a resumable job for owned games that are not confirmed to lack
 * achievements. Only add a game to the user's library after Steam returns its
 * achievement list.
 */
export async function startLibrarySync(
  db: Db,
  steam: SteamClient,
  userId: number,
  steamId: string,
  mode: SyncMode = 'delta',
): Promise<SyncProgress> {
  const owned = await steam.getOwnedGames(steamId);
  const now = Date.now();

  const ownedAppids = owned.map((game) => game.appid);
  const noAchievements = new Set(
    ownedAppids.length === 0
      ? []
      : (await db
          .select({ appid: games.appid })
          .from(games)
          .where(and(eq(games.totalAchievements, 0), inArray(games.appid, ownedAppids)))
        ).map((row) => row.appid),
  );
  const kept = owned.filter((game) => !noAchievements.has(game.appid));

  const progressByAppid = new Map<number, { playtimeMinutes: number | null; lastSynced: number | null }>();
  if (mode === 'delta') {
    const progressRows = await db
      .select({
        appid: userGameProgress.appid,
        playtimeMinutes: userGameProgress.playtimeMinutes,
        lastSynced: userGameProgress.lastSynced,
      })
      .from(userGameProgress)
      .where(eq(userGameProgress.userId, userId));
    for (const row of progressRows) progressByAppid.set(row.appid, row);
  }
  const toCheck = mode === 'delta'
    ? kept.filter((game) => needsRecheck(progressByAppid.get(game.appid), game.playtimeForever, now))
    : kept;

  const stale = owned
    .map((game) => game.appid)
    .filter((appid) => noAchievements.has(appid));
  if (stale.length > 0) {
    await db.transaction(async (tx) => {
      await tx.delete(userAchievements)
        .where(
          and(
            eq(userAchievements.userId, userId),
            inArray(userAchievements.appid, stale),
          ),
        );
      await tx.delete(userGameProgress)
        .where(
          and(
            eq(userGameProgress.userId, userId),
            inArray(userGameProgress.appid, stale),
          ),
        );
    });
  }

  const targets = toCheck
    .sort((a, b) => b.playtimeForever - a.playtimeForever)
    .map((game) => ({
      appid: game.appid,
      name: game.name,
      playtimeMinutes: game.playtimeForever,
      iconUrl: game.iconUrl,
    }));

  await db.delete(librarySyncJobs)
    .where(
      sql`(${librarySyncJobs.updatedAt} < ${now - JOB_TTL_MS})
        OR (${librarySyncJobs.userId} = ${userId} AND ${librarySyncJobs.complete} = 0)`,
    );

  const jobId = randomUUID();
  await db.insert(librarySyncJobs)
    .values({
      jobId,
      userId,
      steamId,
      targetAppids: JSON.stringify(targets),
      owned: owned.length,
      total: targets.length,
      skipped: owned.length - targets.length,
      complete: targets.length === 0 ? 1 : 0,
      updatedAt: now,
    });

  const rows = await db.select()
    .from(librarySyncJobs)
    .where(eq(librarySyncJobs.jobId, jobId))
    .limit(1);
  if (!rows[0]) throw new Error('Failed to create library sync job');
  return toProgress(rows[0]);
}

export type LibraryGameRefresh =
  | { unavailable: true }
  | { unavailable: false; unlockedCount: number; totalCount: number; lastSynced: number };

/**
 * Re-fetch unlock state for one game already in the user's library. Unlike a
 * sync job it never removes data on failure, so a private profile or a Steam
 * hiccup leaves the stored progress untouched. Returns null when the game is
 * not in the library.
 */
export async function refreshLibraryGame(
  db: Db,
  steam: SteamClient,
  userId: number,
  steamId: string,
  appid: number,
): Promise<LibraryGameRefresh | null> {
  const [progress] = await db
    .select({ appid: userGameProgress.appid })
    .from(userGameProgress)
    .where(and(eq(userGameProgress.userId, userId), eq(userGameProgress.appid, appid)))
    .limit(1);
  if (!progress) return null;

  let achievements;
  try {
    achievements = await steam.getPlayerAchievements(steamId, appid);
  } catch (error) {
    if (error instanceof SteamHttpError && error.status === 400) return { unavailable: true };
    throw error;
  }
  if (achievements.length === 0) return { unavailable: true };

  const unlocked = achievements.filter((achievement) => achievement.achieved).length;
  const lastSynced = Date.now();
  await db.transaction(async (tx) => {
    await tx.update(userGameProgress)
      .set({
        unlockedCount: unlocked,
        totalCount: achievements.length,
        lastSynced,
      })
      .where(and(eq(userGameProgress.userId, userId), eq(userGameProgress.appid, appid)));

    for (const achievement of achievements) {
      await tx.insert(userAchievements)
        .values({
          userId,
          appid,
          achievementApiName: achievement.apiName,
          unlocked: achievement.achieved ? 1 : 0,
          unlockedAt: achievement.unlockTime,
        })
        .onDuplicateKeyUpdate({
          set: {
            unlocked: achievement.achieved ? 1 : 0,
            unlockedAt: achievement.unlockTime,
          },
        });
    }
  });

  return {
    unavailable: false,
    unlockedCount: unlocked,
    totalCount: achievements.length,
    lastSynced,
  };
}

/**
 * In-flight batch per job, keyed by jobId. A second `/next` for the same job
 * (second tab, or the auto-resume racing a click) awaits the same promise
 * instead of processing the same Steam batch twice.
 */
const inFlightAdvances = new Map<string, Promise<SyncProgress | null>>();

/** Process the next bounded batch of a user's achievement sync job. */
export async function advanceLibrarySync(
  db: Db,
  steam: SteamClient,
  store: StoreClient,
  community: CommunityClient,
  userId: number,
  jobId: string,
  batchSize: number,
): Promise<SyncProgress | null> {
  const existing = inFlightAdvances.get(jobId);
  if (existing) return existing;
  const run = advanceLibrarySyncJob(db, steam, store, community, userId, jobId, batchSize);
  inFlightAdvances.set(jobId, run);
  try {
    return await run;
  } finally {
    inFlightAdvances.delete(jobId);
  }
}

/**
 * GetSchemaForGame omits descriptions for hidden achievements (D11); the
 * community stats page includes them. Merge them into the schema once the DB
 * is missing any (new game, or Steam grew new hidden achievements) — skipped
 * entirely when every hidden description is already stored.
 */
async function mergeHiddenDescriptions(
  db: Db,
  community: CommunityClient,
  appid: number,
  schema: SteamAchievementSchema[],
): Promise<SteamAchievementSchema[]> {
  if (!schema.some((a) => a.hidden)) return schema;

  const [stored] = await db
    .select({
      total: count(),
      missing: sql<number>`coalesce(sum(case when ${achievementStats.description} is null then 1 else 0 end), 0)`,
    })
    .from(achievementStats)
    .where(
      and(
        eq(achievementStats.appid, appid),
        eq(achievementStats.hidden, 1),
      ),
    );
  const schemaHidden = schema.filter((a) => a.hidden).length;
  if (Number(stored?.total ?? 0) >= schemaHidden && Number(stored?.missing ?? 0) === 0) {
    return schema;
  }

  let fromCommunity: CommunityAchievement[];
  try {
    fromCommunity = await community.getAchievements(appid);
  } catch (error) {
    console.warn(`[sync] Failed to fetch community achievements for app ${appid}`, error);
    return schema;
  }

  const byName = new Map(fromCommunity.map((c) => [c.apiName, c]));
  return schema.map((a) => {
    if (!a.hidden || a.description != null) return a;
    const communityAchievement = byName.get(a.apiName);
    return communityAchievement?.description
      ? { ...a, description: communityAchievement.description }
      : a;
  });
}

interface SyncTarget {
  appid: number;
  name: string | null;
  playtimeMinutes: number;
  iconUrl?: string | null;
}

interface ReadySyncData {
  achievements: SteamPlayerAchievement[];
  schema: SteamAchievementSchema[];
  headerImage: string | null;
}

type SyncFetchOutcome =
  | { kind: 'unavailable' }
  | { kind: 'failed' }
  | ({ kind: 'ready' } & ReadySyncData);

/** Steam calls in flight per batch. The shared token buckets still pace them. */
const SYNC_FETCH_CONCURRENCY = 4;

/** Rows per multi-row INSERT, to stay well under MySQL's placeholder limit. */
const WRITE_CHUNK_SIZE = 500;

export async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const index = next;
      next += 1;
      results[index] = await fn(items[index] as T);
    }
  });
  await Promise.all(workers);
  return results;
}

export function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/** Network-only phase for one game; writes nothing. */
async function fetchSyncData(
  db: Db,
  steam: SteamClient,
  store: StoreClient,
  community: CommunityClient,
  steamId: string,
  appid: number,
): Promise<SyncFetchOutcome> {
  let achievements: SteamPlayerAchievement[];
  try {
    achievements = await steam.getPlayerAchievements(steamId, appid);
  } catch (error) {
    if (error instanceof SteamHttpError && error.status === 400) return { kind: 'unavailable' };
    console.warn(`[sync] Failed to fetch player achievements for app ${appid}`, error);
    return { kind: 'failed' };
  }
  if (achievements.length === 0) return { kind: 'unavailable' };

  const [storedStats, storedGame] = await Promise.all([
    db.select({ apiName: achievementStats.achievementApiName })
      .from(achievementStats)
      .where(eq(achievementStats.appid, appid)),
    db.select({ headerImage: games.headerImage })
      .from(games)
      .where(eq(games.appid, appid))
      .limit(1),
  ]);

  // Schema is global per game, so skip it when every achievement the player
  // has is already described. A new Steam achievement still triggers a fetch.
  const knownNames = new Set(storedStats.map((row) => row.apiName));
  let schema: SteamAchievementSchema[] = [];
  if (!achievements.every((a) => knownNames.has(a.apiName))) {
    try {
      schema = await steam.getSchemaForGame(appid);
    } catch (error) {
      // Keep successful completion data even when Steam's schema endpoint fails.
      console.warn(`[sync] Failed to fetch achievement schema for app ${appid}`, error);
    }
    schema = await mergeHiddenDescriptions(db, community, appid, schema);
  }

  // A null header leaves any stored header in place (see persistGame).
  let headerImage: string | null = null;
  const knownHeader = storedGame[0]?.headerImage;
  if (knownHeader == null || knownHeader.length === 0) {
    try {
      headerImage = (await store.getAppDetails(appid))?.headerImage ?? null;
    } catch (error) {
      console.warn(`[sync] Failed to fetch store image for app ${appid}`, error);
    }
  }

  return { kind: 'ready', achievements, schema, headerImage };
}

/** Persists one game atomically; achievement rows go in as multi-row upserts. */
async function persistGame(
  db: Db,
  userId: number,
  target: SyncTarget,
  data: ReadySyncData,
): Promise<void> {
  const { appid } = target;
  const { achievements, schema, headerImage } = data;
  const unlocked = achievements.filter((achievement) => achievement.achieved).length;
  const now = Date.now();

  await db.transaction(async (tx) => {
    await tx.insert(games)
      .values({
        appid,
        name: target.name,
        headerImage,
        iconUrl: target.iconUrl ?? null,
        createdAt: now,
        updatedAt: now,
        totalAchievements: achievements.length,
      })
      .onDuplicateKeyUpdate({
        set: {
          name: sql`coalesce(${games.name}, ${target.name})`,
          headerImage: headerImage
            ? sql`values(${games.headerImage})`
            : sql`${games.headerImage}`,
          iconUrl: target.iconUrl
            ? sql`values(${games.iconUrl})`
            : sql`${games.iconUrl}`,
          totalAchievements: sql`greatest(coalesce(${games.totalAchievements}, 0), ${achievements.length})`,
          updatedAt: now,
        },
      });

    await tx.insert(userGameProgress)
      .values({
        userId,
        appid,
        playtimeMinutes: target.playtimeMinutes,
        unlockedCount: unlocked,
        totalCount: achievements.length,
        lastSynced: now,
      })
      .onDuplicateKeyUpdate({
        set: {
          playtimeMinutes: target.playtimeMinutes,
          unlockedCount: unlocked,
          totalCount: achievements.length,
          lastSynced: now,
        },
      });

    for (const rows of chunk(achievements, WRITE_CHUNK_SIZE)) {
      await tx.insert(userAchievements)
        .values(rows.map((achievement) => ({
          userId,
          appid,
          achievementApiName: achievement.apiName,
          unlocked: achievement.achieved ? 1 : 0,
          unlockedAt: achievement.unlockTime,
        })))
        .onDuplicateKeyUpdate({
          set: {
            unlocked: sql`values(${userAchievements.unlocked})`,
            unlockedAt: sql`values(${userAchievements.unlockedAt})`,
          },
        });
    }

    for (const rows of chunk(schema, WRITE_CHUNK_SIZE)) {
      await tx.insert(achievementStats)
        .values(rows.map((achievement) => {
          const nlp = classifyAchievement(achievement.displayName, achievement.description);
          return {
            appid,
            achievementApiName: achievement.apiName,
            displayName: achievement.displayName,
            description: achievement.description,
            hidden: achievement.hidden ? 1 : 0,
            icon: achievement.icon,
            icongray: achievement.icongray,
            nlpDifficultyPrior: nlp.prior,
            nlpFlags: JSON.stringify(nlp.flags),
            lastUpdated: now,
          };
        }))
        .onDuplicateKeyUpdate({
          set: {
            displayName: sql`values(${achievementStats.displayName})`,
            description: sql`coalesce(values(${achievementStats.description}), ${achievementStats.description})`,
            hidden: sql`values(${achievementStats.hidden})`,
            icon: sql`values(${achievementStats.icon})`,
            icongray: sql`values(${achievementStats.icongray})`,
            nlpDifficultyPrior: sql`values(${achievementStats.nlpDifficultyPrior})`,
            nlpFlags: sql`values(${achievementStats.nlpFlags})`,
            lastUpdated: sql`values(${achievementStats.lastUpdated})`,
          },
        });
    }
  });
}

async function advanceLibrarySyncJob(
  db: Db,
  steam: SteamClient,
  store: StoreClient,
  community: CommunityClient,
  userId: number,
  jobId: string,
  batchSize: number,
): Promise<SyncProgress | null> {
  const rows = await db.select()
    .from(librarySyncJobs)
    .where(
      and(
        eq(librarySyncJobs.jobId, jobId),
        eq(librarySyncJobs.userId, userId),
        gt(librarySyncJobs.updatedAt, Date.now() - JOB_TTL_MS),
      ),
    )
    .limit(1);
  const job = rows[0];
  if (!job) return null;
  if (job.complete === 1) return toProgress(job);

  const targets: SyncTarget[] = JSON.parse(job.targetAppids);
  let processed = job.processed;
  let withAchievements = job.withAchievements;
  let unavailable = job.unavailable;
  let failed = job.failed;
  const batch = targets.slice(processed, processed + batchSize);
  const fetched = await mapWithConcurrency(batch, SYNC_FETCH_CONCURRENCY, (target) =>
    fetchSyncData(db, steam, store, community, job.steamId, target.appid),
  );

  const persisted: number[] = [];
  for (const [index, target] of batch.entries()) {
    const { appid } = target;
    const outcome = fetched[index] as SyncFetchOutcome;
    if (outcome.kind === 'unavailable') {
      unavailable += 1;
      await removeUserGame(db, userId, appid);
      processed += 1;
      continue;
    }
    if (outcome.kind === 'failed') {
      failed += 1;
      processed += 1;
      continue;
    }

    try {
      await persistGame(db, userId, target, outcome);
    } catch (error) {
      failed += 1;
      processed += 1;
      console.error(`[sync] Failed to persist sync data for app ${appid}`, error);
      continue;
    }
    persisted.push(appid);
    withAchievements += 1;
    processed += 1;
  }

  // Queueing for the crawler is best-effort: the games' data is already
  // persisted, so a queue hiccup must not count the sync as failed.
  if (persisted.length > 0) {
    try {
      await enqueueGames(db, persisted, { source: 'user', userCount: 1 });
    } catch (error) {
      console.warn(`[sync] Failed to enqueue apps ${persisted.join(', ')} for crawling`, error);
    }
  }

  const updatedAt = Date.now();
  const complete = processed >= job.total;
  try {
    const result = await db.update(librarySyncJobs)
      .set({
        processed,
        withAchievements,
        unavailable,
        failed,
        complete: complete ? 1 : 0,
        updatedAt,
      })
      .where(
        and(
          eq(librarySyncJobs.jobId, jobId),
          eq(librarySyncJobs.userId, userId),
          // Optimistic lock: only apply our counters if the job still sits
          // where we found it. A concurrent advance (other Passenger process)
          // wins; our data writes are idempotent upserts, so overlap is safe.
          eq(librarySyncJobs.processed, job.processed),
        ),
      );
    if (result[0].affectedRows === 0) {
      const fresh = await db.select()
        .from(librarySyncJobs)
        .where(
          and(
            eq(librarySyncJobs.jobId, jobId),
            eq(librarySyncJobs.userId, userId),
          ),
        )
        .limit(1);
      if (fresh[0]) return toProgress(fresh[0]);
    }
  } catch (error) {
    console.error(`[sync] Failed to persist progress for job ${jobId}`, error);
  }

  return {
    jobId,
    owned: job.owned,
    total: job.total,
    processed,
    withAchievements,
    unavailable,
    failed,
    skipped: job.skipped,
    complete,
  };
}
