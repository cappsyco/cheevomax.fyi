import { and, count, eq, isNull } from 'drizzle-orm';
import {
  type CommunityAchievement,
  type CommunityClient,
  achievementStats,
  type Db,
} from '@cheevomax/shared';

/**
 * True when this game has hidden achievements whose description is still
 * missing. Steam's GetSchemaForGame omits descriptions for hidden achievements,
 * so these are the ones we need to backfill from the community page.
 */
export function needsCommunityFill(db: Db, appid: number): boolean {
  const row = db
    .select({ n: count() })
    .from(achievementStats)
    .where(
      and(
        eq(achievementStats.appid, appid),
        eq(achievementStats.hidden, 1),
        isNull(achievementStats.description),
      ),
    )
    .get();
  return (row?.n ?? 0) > 0;
}

export interface CommunityFillResult {
  fetched: number;
  updated: number;
  failed: number;
}

/**
 * Write community-sourced descriptions/icons onto achievement_stats. Only
 * fills gaps (existing values win) so the richer official schema is never
 * clobbered. Returns the number of rows updated.
 */
export function applyCommunityData(
  db: Db,
  appid: number,
  achievements: CommunityAchievement[],
  now: number,
): number {
  const byName = new Map(achievements.map((a) => [a.apiName, a]));

  const rows = db
    .select({
      apiName: achievementStats.achievementApiName,
      description: achievementStats.description,
      icon: achievementStats.icon,
      icongray: achievementStats.icongray,
    })
    .from(achievementStats)
    .where(eq(achievementStats.appid, appid))
    .all();

  let updated = 0;
  db.transaction((tx) => {
    for (const row of rows) {
      const community = byName.get(row.apiName);
      if (!community) continue;

      const patch: Partial<typeof achievementStats.$inferInsert> = {};
      if (community.description && row.description == null) {
        patch.description = community.description;
      }
      if (community.icon && row.icon == null) patch.icon = community.icon;
      if (community.iconGray && row.icongray == null) {
        patch.icongray = community.iconGray;
      }
      if (Object.keys(patch).length === 0) continue;

      patch.lastUpdated = now;
      tx.update(achievementStats)
        .set(patch)
        .where(
          and(
            eq(achievementStats.appid, appid),
            eq(achievementStats.achievementApiName, row.apiName),
          ),
        )
        .run();
      updated += 1;
    }
  });
  return updated;
}

/**
 * Fetch a game's community achievement page and fill any missing hidden
 * descriptions/icons. Best-effort: failures are counted, never thrown, so a
 * community miss cannot break the crawl.
 */
export async function refreshCommunityData(
  db: Db,
  community: CommunityClient,
  appid: number,
  now: number,
): Promise<CommunityFillResult> {
  let achievements: CommunityAchievement[];
  try {
    achievements = await community.getAchievements(appid);
  } catch {
    return { fetched: 0, updated: 0, failed: 1 };
  }
  if (achievements.length === 0) return { fetched: 0, updated: 0, failed: 1 };

  return {
    fetched: 1,
    updated: applyCommunityData(db, appid, achievements, now),
    failed: 0,
  };
}
