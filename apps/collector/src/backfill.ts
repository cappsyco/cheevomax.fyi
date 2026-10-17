import { count, lte } from 'drizzle-orm';
import {
  crawlQueue,
  enqueueGames,
  games,
  openDb,
  resetCrawlSchedule,
} from '@cheevomax/shared';

async function main(): Promise<void> {
  const db = await openDb();
  const now = Date.now();

  // Count known games.
  const gameRows = await db
    .select({ appid: games.appid })
    .from(games);
  const allGames = gameRows.map((r) => r.appid);

  // Enqueue any missing; reset ALL queue rows to be due immediately.
  const inserted = await enqueueGames(db, allGames, {
    source: 'user',
    nextCrawlAt: now,
  });
  const reset = await resetCrawlSchedule(db);

  const queueSize = (await db.select({ n: count() }).from(crawlQueue))[0]?.n ?? 0;
  const due = (await db
      .select({ n: count() })
      .from(crawlQueue)
      .where(lte(crawlQueue.nextCrawlAt, now)))[0]?.n ?? 0;

  console.log('[backfill] games known:', allGames.length);
  console.log('[backfill] newly queued:', inserted);
  console.log('[backfill] reset due (all rows):', reset);
  console.log('[backfill] queue size:', queueSize);
  console.log('[backfill] due now:', due);
  await db.$client.end();
}

main().catch((error) => {
  console.error('[backfill] fatal:', error);
  process.exit(1);
});
