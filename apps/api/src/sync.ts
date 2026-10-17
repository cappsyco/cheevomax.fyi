import { and, eq, inArray } from 'drizzle-orm';
import {
  enqueueGames,
  games,
  userAchievements,
  userGameProgress,
  type Db,
  type SteamClient,
} from '@cheevomax/shared';

export interface SyncResult {
  owned: number;
  withAchievements: number;
  skipped: number;
}

/**
 * Pull the user's owned games (playtime) and, for the most-played titles,
 * per-achievement completion. Cached in user_game_progress. Completion data
 * needs one GetPlayerAchievements call per game, so we cap per sync.
 */
export async function syncLibrary(
  db: Db,
  steam: SteamClient,
  userId: number,
  steamId: string,
  limit: number,
): Promise<SyncResult> {
  const owned = await steam.getOwnedGames(steamId);
  const now = Date.now();

  // Games the collector has confirmed have no achievements. They are omitted
  // from the library entirely (not shown, not stored, not re-queued).
  const noAchievements = new Set(
    db
      .select({ appid: games.appid })
      .from(games)
      .where(eq(games.totalAchievements, 0))
      .all()
      .map((r) => r.appid),
  );

  const kept = owned.filter((g) => !noAchievements.has(g.appid));

  db.transaction((tx) => {
    for (const g of kept) {
      tx.insert(games)
        .values({ appid: g.appid, name: g.name, createdAt: now, updatedAt: now })
        .onConflictDoNothing()
        .run();

      tx.insert(userGameProgress)
        .values({
          userId,
          appid: g.appid,
          playtimeMinutes: g.playtimeForever,
          lastSynced: now,
        })
        .onConflictDoUpdate({
          target: [userGameProgress.userId, userGameProgress.appid],
          set: { playtimeMinutes: g.playtimeForever, lastSynced: now },
        })
        .run();
    }
  });

  // Drop any library rows left behind for games since confirmed to have no
  // achievements (e.g. marked after this user's previous sync).
  if (noAchievements.size > 0) {
    const stale = owned
      .map((g) => g.appid)
      .filter((appid) => noAchievements.has(appid));
    if (stale.length > 0) {
      db.delete(userGameProgress)
        .where(
          and(
            eq(userGameProgress.userId, userId),
            inArray(userGameProgress.appid, stale),
          ),
        )
        .run();
    }
  }

  // Queue any newly-seen games so the collector will start scoring them.
  enqueueGames(
    db,
    kept.map((g) => g.appid),
    { source: 'user', userCount: 1 },
  );

  const targets = kept
    .filter((g) => g.playtimeForever > 0)
    .sort((a, b) => b.playtimeForever - a.playtimeForever)
    .slice(0, limit);

  let withAchievements = 0;
  for (const g of targets) {
    try {
      const achievements = await steam.getPlayerAchievements(steamId, g.appid);
      if (achievements.length === 0) continue;

      const unlocked = achievements.filter((a) => a.achieved).length;
      db.update(userGameProgress)
        .set({
          unlockedCount: unlocked,
          totalCount: achievements.length,
          lastSynced: Date.now(),
        })
        .where(
          and(
            eq(userGameProgress.userId, userId),
            eq(userGameProgress.appid, g.appid),
          ),
        )
        .run();

      db.transaction((tx) => {
        for (const a of achievements) {
          tx.insert(userAchievements)
            .values({
              userId,
              appid: g.appid,
              achievementApiName: a.apiName,
              unlocked: a.achieved ? 1 : 0,
              unlockedAt: a.unlockTime,
            })
            .onConflictDoUpdate({
              target: [
                userAchievements.userId,
                userAchievements.appid,
                userAchievements.achievementApiName,
              ],
              set: {
                unlocked: a.achieved ? 1 : 0,
                unlockedAt: a.unlockTime,
              },
            })
            .run();
        }
      });

      withAchievements += 1;
    } catch {
      // No stats, private, or rate-limited — leave completion unknown.
    }
  }

  return {
    owned: owned.length,
    withAchievements,
    skipped: Math.max(owned.length - targets.length, 0),
  };
}
