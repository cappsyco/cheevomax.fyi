import { and, desc, eq, lt } from 'drizzle-orm';
import {
  achievementPctHistory,
  type Db,
  type GlobalAchievementPercentage,
} from '@cheevomax/shared';

/** Persist one capture of every achievement's global percentage. */
export function saveSnapshot(
  db: Db,
  appid: number,
  percentages: GlobalAchievementPercentage[],
  capturedAt: number,
): number {
  let inserted = 0;
  db.transaction((tx) => {
    for (const { apiName, percent } of percentages) {
      const result = tx
        .insert(achievementPctHistory)
        .values({ appid, achievementApiName: apiName, globalPct: percent, capturedAt })
        .onConflictDoNothing()
        .run();
      inserted += result.changes;
    }
  });
  return inserted;
}

/**
 * Max absolute percentage-point change across achievements versus the most
 * recent previous snapshot. Returns null when there is no earlier snapshot.
 * Achievements with no prior row are ignored (they cannot be compared).
 */
export function computePctChange(
  db: Db,
  appid: number,
  percentages: GlobalAchievementPercentage[],
  before: number,
): number | null {
  const previous = db
    .select({ capturedAt: achievementPctHistory.capturedAt })
    .from(achievementPctHistory)
    .where(
      and(
        eq(achievementPctHistory.appid, appid),
        lt(achievementPctHistory.capturedAt, before),
      ),
    )
    .orderBy(desc(achievementPctHistory.capturedAt))
    .limit(1)
    .get();

  if (!previous) return null;

  const previousRows = db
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
    )
    .all();

  const previousByName = new Map(previousRows.map((r) => [r.apiName, r.globalPct]));

  let maxChange = 0;
  for (const { apiName, percent } of percentages) {
    const prior = previousByName.get(apiName);
    if (prior === undefined) continue;
    maxChange = Math.max(maxChange, Math.abs(percent - prior));
  }

  return maxChange;
}
