import { and, desc, eq, lt } from 'drizzle-orm';
import {
  achievementPctHistory,
  type Db,
  type GlobalAchievementPercentage,
} from '@cheevomax/shared';

/** Persist one capture of every achievement's global percentage. */
export async function saveSnapshot(
  db: Db,
  appid: number,
  percentages: GlobalAchievementPercentage[],
  capturedAt: number,
): Promise<number> {
  if (percentages.length === 0) return 0;
  const result = await db
    .insert(achievementPctHistory)
    .ignore()
    .values(percentages.map(({ apiName, percent }) => ({
      appid,
      achievementApiName: apiName,
      globalPct: percent,
      capturedAt,
    })));
  return result[0].affectedRows;
}

/**
 * Max absolute percentage-point change across achievements versus the most
 * recent previous snapshot. Returns null when there is no earlier snapshot.
 * Achievements with no prior row are ignored (they cannot be compared).
 */
export async function computePctChange(
  db: Db,
  appid: number,
  percentages: GlobalAchievementPercentage[],
  before: number,
): Promise<number | null> {
  const [previous] = await db
    .select({ capturedAt: achievementPctHistory.capturedAt })
    .from(achievementPctHistory)
    .where(
      and(
        eq(achievementPctHistory.appid, appid),
        lt(achievementPctHistory.capturedAt, before),
      ),
    )
    .orderBy(desc(achievementPctHistory.capturedAt))
    .limit(1);

  if (!previous) return null;

  const previousRows = await db
    .select({
      apiName: achievementPctHistory.achievementApiName,
      globalPct: achievementPctHistory.globalPct,
    })
    .from(achievementPctHistory)
    .where(
      and(
        eq(achievementPctHistory.appid, appid),
        eq(achievementPctHistory.capturedAt, previous.capturedAt),
      ),
    );

  const previousByName = new Map(previousRows.map((r) => [r.apiName, r.globalPct]));

  let maxChange = 0;
  for (const { apiName, percent } of percentages) {
    const prior = previousByName.get(apiName);
    if (prior === undefined) continue;
    maxChange = Math.max(maxChange, Math.abs(percent - prior));
  }

  return maxChange;
}
