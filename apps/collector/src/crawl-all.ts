import { count, lte } from 'drizzle-orm';
import {
  config,
  crawlQueue,
  openDb,
} from '@cheevomax/shared';
import { LockHeldError } from './lib/lock';
import { runTick } from './index';

const SLEEP_MS = 1000;
const MAX_ROUNDS = 200;
const MAX_ZERO_ROUNDS = 3;

function dueCount(db: ReturnType<typeof openDb>): number {
  return (
    db
      .select({ n: count() })
      .from(crawlQueue)
      .where(lte(crawlQueue.nextCrawlAt, Date.now()))
      .get()?.n ?? 0
  );
}

async function main(): Promise<void> {
  const db = openDb(config.DB_PATH);
  const started = Date.now();
  let rounds = 0;
  let zeroRounds = 0;

  while (rounds < MAX_ROUNDS) {
    const due = dueCount(db);
    if (due === 0) {
      console.log(`[crawl-all] no games due; stopping after ${rounds} round(s) in ${((Date.now() - started) / 1000).toFixed(0)}s`);
      return;
    }

    rounds += 1;
    try {
      const r = await runTick();
      console.log(
        `[crawl-all] round ${rounds}/${MAX_ROUNDS}: due-start=${r.due} crawled=${r.crawled} rescored=${r.rescored}; remaining=${dueCount(db)}`,
      );
      if (r.crawled === 0) {
        zeroRounds += 1;
        if (zeroRounds >= MAX_ZERO_ROUNDS) {
          console.log(
            `[crawl-all] crawled 0 games ${zeroRounds} times; stopping (Steam 429/backoff likely). Remaining: ${dueCount(db)}`,
          );
          return;
        }
        console.log(`[crawl-all] crawled 0; sleeping ${60}s before retry (zero round ${zeroRounds})`);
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

  console.log(`[crawl-all] reached max rounds (${MAX_ROUNDS}); remaining due: ${dueCount(db)}`);
}

main().catch((error) => {
  console.error('[crawl-all] fatal:', error);
  process.exit(1);
});
