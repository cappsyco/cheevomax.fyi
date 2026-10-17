import { count, lte } from 'drizzle-orm';
import {
  config,
  crawlQueue,
  enqueueGames,
  games,
  openDb,
  resetCrawlSchedule,
} from '@cheevomax/shared';

async function main(): Promise<void> {
  const db = openDb(config.DB_PATH);
  const now = Date.now();

  // Count known games.
  const allGames = db
    .select({ appid: games.appid })
    .from(games)
    .all()
    .map((r) => r.appid);

  // Enqueue any missing; reset ALL queue rows to be due immediately.
  const inserted = enqueueGames(db, allGames, {
    source: 'user',
    nextCrawlAt: now,
  });
  const reset = resetCrawlSchedule(db);

  const queueSize = (
    db.select({ n: count() }).from(crawlQueue).get()?.n ?? 0
  );
  const due = (
    db
      .select({ n: count() })
      .from(crawlQueue)
      .where(lte(crawlQueue.nextCrawlAt, now))
      .get()?.n ?? 0
  );

  console.log('[backfill] games known:', allGames.length);
  console.log('[backfill] newly queued:', inserted);
  console.log('[backfill] reset due (all rows):', reset);
  console.log('[backfill] queue size:', queueSize);
  console.log('[backfill] due now:', due);
}

main().catch((error) => {
  console.error('[backfill] fatal:', error);
  process.exit(1);
});
