import { inArray } from 'drizzle-orm';
import type { Db } from '../db/client';
import { crawlQueue } from '../db/schema';
import { priorityScore } from './priority';

export interface EnqueueOptions {
  /** Provenance for the queue row; existing rows are left untouched. */
  source?: string;
  /** When the game becomes due for crawling. Defaults to now. */
  nextCrawlAt?: number;
  /** Number of our users who own the game (drives priority). */
  userCount?: number;
}

/**
 * Add games to the crawl queue if they are not already present. Existing rows
 * are never modified, so this is safe to call on every library sync.
 * Returns the number of rows actually inserted.
 */
export async function enqueueGames(
  db: Db,
  appids: number[],
  options: EnqueueOptions = {},
): Promise<number> {
  if (appids.length === 0) return 0;

  const now = Date.now();
  const source = options.source ?? 'user';
  const nextCrawlAt = options.nextCrawlAt ?? now;
  const userCount = options.userCount ?? 0;
  const unique = [...new Set(appids)];

  let inserted = 0;
  await db.transaction(async (tx) => {
    for (let i = 0; i < unique.length; i += 200) {
      const chunk = unique.slice(i, i + 200);
      const result = await tx
        .insert(crawlQueue)
        .ignore()
        .values(
          chunk.map((appid) => ({
            appid,
            source,
            userCount,
            priorityScore: priorityScore(userCount, null),
            nextCrawlAt,
            addedAt: now,
          })),
        );
      inserted += result[0].affectedRows;
    }
  });
  return inserted;
}

/**
 * Make queued games due immediately. With no `appids`, resets the whole queue
 * (used to force a full re-crawl). Returns the number of rows touched.
 */
export async function resetCrawlSchedule(db: Db, appids?: number[]): Promise<number> {
  const now = Date.now();
  if (appids && appids.length > 0) {
    if (appids.length === 0) return 0;
    const result = await db
      .update(crawlQueue)
      .set({ nextCrawlAt: now })
      .where(inArray(crawlQueue.appid, appids));
    return result[0].affectedRows;
  }
  const result = await db.update(crawlQueue).set({ nextCrawlAt: now });
  return result[0].affectedRows;
}
