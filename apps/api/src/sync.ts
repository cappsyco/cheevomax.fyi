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
} from '@cheevomax/shared';

const JOB_TTL_MS = 24 * 60 * 60 * 1000;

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

  const targets = kept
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

  const targets: Array<{
    appid: number;
    name: string | null;
    playtimeMinutes: number;
    iconUrl?: string | null;
  }> = JSON.parse(job.targetAppids);
  let processed = job.processed;
  let withAchievements = job.withAchievements;
  let unavailable = job.unavailable;
  let failed = job.failed;
  const batch = targets.slice(processed, processed + batchSize);
  for (const target of batch) {
    const { appid } = target;
    let achievements;
    try {
      achievements = await steam.getPlayerAchievements(job.steamId, appid);
    } catch (error) {
      if (error instanceof SteamHttpError && error.status === 400) {
        unavailable += 1;
        await removeUserGame(db, userId, appid);
      } else {
        failed += 1;
        console.warn(`[sync] Failed to fetch player achievements for app ${appid}`, error);
      }
      processed += 1;
      continue;
    }

    if (achievements.length === 0) {
      unavailable += 1;
      await removeUserGame(db, userId, appid);
      processed += 1;
      continue;
    }

    let schema: SteamAchievementSchema[] = [];
    try {
      schema = await steam.getSchemaForGame(appid);
    } catch (error) {
      // Keep successful completion data even when Steam's schema endpoint fails.
      console.warn(`[sync] Failed to fetch achievement schema for app ${appid}`, error);
    }
    schema = await mergeHiddenDescriptions(db, community, appid, schema);

    // Header art only needs fetching once per game; the collector backfills the rest.
    const [known] = await db
      .select({ headerImage: games.headerImage })
      .from(games)
      .where(eq(games.appid, appid))
      .limit(1);
    let headerImage: string | null = known?.headerImage ?? null;
    if (known?.headerImage == null) {
      try {
        headerImage = (await store.getAppDetails(appid))?.headerImage ?? null;
      } catch (error) {
        console.warn(`[sync] Failed to fetch store image for app ${appid}`, error);
      }
    }

    const unlocked = achievements.filter((achievement) => achievement.achieved).length;
    try {
      await db.transaction(async (tx) => {
        await tx.insert(games)
          .values({
            appid,
            name: target.name,
            headerImage,
            iconUrl: target.iconUrl ?? null,
            createdAt: Date.now(),
            updatedAt: Date.now(),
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
              updatedAt: Date.now(),
            },
          });

        await tx.insert(userGameProgress)
          .values({
            userId,
            appid,
            playtimeMinutes: target.playtimeMinutes,
            unlockedCount: unlocked,
            totalCount: achievements.length,
            lastSynced: Date.now(),
          })
          .onDuplicateKeyUpdate({
            set: {
              playtimeMinutes: target.playtimeMinutes,
              unlockedCount: unlocked,
              totalCount: achievements.length,
              lastSynced: Date.now(),
            },
          });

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

        for (const achievement of schema) {
          const nlp = classifyAchievement(achievement.displayName, achievement.description);
          await tx.insert(achievementStats)
            .values({
              appid,
              achievementApiName: achievement.apiName,
              displayName: achievement.displayName,
              description: achievement.description,
              hidden: achievement.hidden ? 1 : 0,
              icon: achievement.icon,
              icongray: achievement.icongray,
              nlpDifficultyPrior: nlp.prior,
              nlpFlags: JSON.stringify(nlp.flags),
              lastUpdated: Date.now(),
            })
            .onDuplicateKeyUpdate({
              set: {
                displayName: achievement.displayName,
                description: sql`coalesce(${achievement.description}, ${achievementStats.description})`,
                hidden: achievement.hidden ? 1 : 0,
                icon: achievement.icon,
                icongray: achievement.icongray,
                nlpDifficultyPrior: nlp.prior,
                nlpFlags: JSON.stringify(nlp.flags),
                lastUpdated: Date.now(),
              },
            });
        }
      });
      // Queueing for the crawler is best-effort: the game's data is already
      // persisted, so a queue hiccup must not count the sync as failed.
      try {
        await enqueueGames(db, [appid], { source: 'user', userCount: 1 });
      } catch (error) {
        console.warn(`[sync] Failed to enqueue app ${appid} for crawling`, error);
      }
    } catch (error) {
      failed += 1;
      processed += 1;
      console.error(`[sync] Failed to persist sync data for app ${appid}`, error);
      continue;
    }

    withAchievements += 1;
    processed += 1;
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
