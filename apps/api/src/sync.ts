import { randomUUID } from 'node:crypto';
import { and, eq, gt, inArray, sql } from 'drizzle-orm';
import {
  enqueueGames,
  achievementStats,
  classifyAchievement,
  games,
  librarySyncJobs,
  SteamHttpError,
  type StoreClient,
  userAchievements,
  userGameProgress,
  type Db,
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

  const noAchievements = new Set(
    (await db
      .select({ appid: games.appid })
      .from(games)
      .where(eq(games.totalAchievements, 0))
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

/** Process the next bounded batch of a user's achievement sync job. */
export async function advanceLibrarySync(
  db: Db,
  steam: SteamClient,
  store: StoreClient,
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

  const targets: Array<{ appid: number; name: string | null; playtimeMinutes: number }> =
    JSON.parse(job.targetAppids);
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

    let schema: Awaited<ReturnType<SteamClient['getSchemaForGame']>> = [];
    try {
      schema = await steam.getSchemaForGame(appid);
    } catch (error) {
      // Keep successful completion data even when Steam's schema endpoint fails.
      console.warn(`[sync] Failed to fetch achievement schema for app ${appid}`, error);
    }

    let headerImage: string | null = null;
    try {
      headerImage = (await store.getAppDetails(appid))?.headerImage ?? null;
    } catch (error) {
      console.warn(`[sync] Failed to fetch store image for app ${appid}`, error);
    }

    const unlocked = achievements.filter((achievement) => achievement.achieved).length;
    try {
      await db.transaction(async (tx) => {
        await tx.insert(games)
          .values({
            appid,
            name: target.name,
            headerImage,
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
      await enqueueGames(db, [appid], { source: 'user', userCount: 1 });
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
    await db.update(librarySyncJobs)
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
        ),
      );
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
