import { and, eq, exists, gt, inArray, isNull, notExists } from 'drizzle-orm';
import {
  achievementStats,
  crawlQueue,
  games,
  userAchievements,
  userGameProgress,
  type Db,
} from '@cheevomax/shared';

const DAY_MS = 24 * 60 * 60 * 1000;
// Games Steam reports no stats for are re-checked ~90 days out; genuine
// failures retry within hours. Only treat games backed off past this horizon
// as confirmed no-achievement so transient failures are not misclassified.
const CONFIRMED_HORIZON_MS = 30 * DAY_MS;

export interface PruneResult {
  /** Games newly marked as having no achievements (`total_achievements = 0`). */
  marked: number;
  /** Library rows removed for games known to have no achievements. */
  removed: number;
}

/**
 * Classify confirmed no-stats games as `total_achievements = 0` (distinct from
 * NULL, which means "not yet crawled") and drop their library rows. The games
 * row is kept as a tombstone so `/api/library/sync` will skip re-adding them.
 */
export async function pruneNoAchievementGames(
  db: Db,
  { now = Date.now() }: { now?: number } = {},
): Promise<PruneResult> {
  const cutoff = now + CONFIRMED_HORIZON_MS;

  const marked = await db
    .update(games)
    .set({ totalAchievements: 0, updatedAt: now })
    .where(
      and(
        isNull(games.totalAchievements),
        notExists(
          db
            .select({ appid: achievementStats.appid })
            .from(achievementStats)
            .where(eq(achievementStats.appid, games.appid)),
        ),
        exists(
          db
            .select({ appid: crawlQueue.appid })
            .from(crawlQueue)
            .where(
              and(
                eq(crawlQueue.appid, games.appid),
                gt(crawlQueue.nextCrawlAt, cutoff),
              ),
            ),
        ),
      ),
    );

  const noAchievementAppids = db
    .select({ appid: games.appid })
    .from(games)
    .where(eq(games.totalAchievements, 0));

  const removed = await db.transaction(async (tx) => {
    await tx
      .delete(userAchievements)
      .where(inArray(userAchievements.appid, noAchievementAppids));
    return tx
      .delete(userGameProgress)
      .where(inArray(userGameProgress.appid, noAchievementAppids));
  });

  return { marked: marked[0].affectedRows, removed: removed[0].affectedRows };
}
