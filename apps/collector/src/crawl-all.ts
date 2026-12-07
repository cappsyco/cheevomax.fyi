import { closeDb, crawlQueue, type Db, openDb } from '@cheevomax/shared';
import { count, lte } from 'drizzle-orm';
import { runTick } from './index';
import { LockHeldError } from './lib/lock';

const SLEEP_MS = 1000;
const MAX_ROUNDS = 200;
const MAX_ZERO_ROUNDS = 3;

async function dueCount(db: Db): Promise<number> {
  return (
    (
      await db
        .select({ n: count() })
        .from(crawlQueue)
        .where(lte(crawlQueue.nextCrawlAt, Date.now()))
    )[0]?.n ?? 0
  );
}

async function main(): Promise<void> {
  const db = await openDb();
  const started = Date.now();
  let rounds = 0;
  let zeroRounds = 0;

  try {
    while (rounds < MAX_ROUNDS) {
      const due = await dueCount(db);
      if (due === 0) {
        console.log(
          `[crawl-all] no games due; stopping after ${rounds} round(s) in ${((Date.now() - started) / 1000).toFixed(0)}s`,
        );
        return;
      }

      rounds += 1;
      try {
        const r = await runTick();
        console.log(
          `[crawl-all] round ${rounds}/${MAX_ROUNDS}: due-start=${r.due} crawled=${r.crawled} rescored=${r.rescored}; remaining=${await dueCount(db)}`,
        );
        if (r.crawled === 0) {
          zeroRounds += 1;
          if (zeroRounds >= MAX_ZERO_ROUNDS) {
            console.log(
              `[crawl-all] crawled 0 games ${zeroRounds} times; stopping (Steam 429/backoff likely). Remaining: ${await dueCount(db)}`,
            );
            return;
          }
          console.log(
            `[crawl-all] crawled 0; sleeping ${60}s before retry (zero round ${zeroRounds})`,
          );
          await new Promise((resolve) => setTimeout(resolve, 60 * 1000));
        } else {
          zeroRounds = 0;
          await new Promise((resolve) => setTimeout(resolve, SLEEP_MS));
        }
      } catch (error) {
        if (error instanceof LockHeldError) {
          console.log('[crawl-all] tick skipped (lock held); sleeping 5s');
          await new Promise((resolve) => setTimeout(resolve, 5000));
          continue;
        }
        console.error('[crawl-all] fatal:', error);
        process.exit(1);
      }
    }

    console.log(
      `[crawl-all] reached max rounds (${MAX_ROUNDS}); remaining due: ${await dueCount(db)}`,
    );
  } finally {
    await closeDb(db);
  }
}

main().catch((error) => {
  console.error('[crawl-all] fatal:', error);
  process.exit(1);
});
