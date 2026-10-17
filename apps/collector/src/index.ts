import { pathToFileURL } from 'node:url';
import { asc, desc, eq, lte } from 'drizzle-orm';
import {
  CommunityClient,
  type Db,
  SteamClient,
  SteamHttpError,
  StoreClient,
  TokenBucket,
  config,
  closeDb,
  crawlQueue,
  failureBackoffMs,
  games,
  nextCrawlIntervalMs,
  openDb,
  priorityScore,
} from '@cheevomax/shared';
import { computePctChange, saveSnapshot } from './lib/history';
import { refreshOwnerBands } from './lib/owners';
import { ensureSchema } from './lib/schema';
import { needsCommunityFill, refreshCommunityData } from './lib/community';
import { missingHeaderImageAppids, refreshStoreImage } from './lib/store';
import { rescoreCorpus } from './lib/scoring';
import { LockHeldError, acquireLock } from './lib/lock';

const DAY_MS = 24 * 60 * 60 * 1000;
const NO_STATS_RECHECK_MS = 90 * DAY_MS;
// SteamSpy is a separate, slower source; keep the per-tick owner refresh small
// so the tick stays fast. Bands trickle in across ticks as games are crawled.
const OWNERS_PER_TICK = 8;
// New games get their header art resolved from the store API; this only needs
// to keep up with genuinely new titles, so a small budget suffices.
const STORE_IMAGES_PER_TICK = 8;

export interface TickResult {
  /** Games that were due when the tick started (may exceed the budget). */
  due: number;
  crawled: number;
  snapshotRows: number;
  rescored: number;
}

export async function runTick(): Promise<TickResult> {
  const release = acquireLock(config.COLLECTOR_LOCK_PATH, config.LOCK_STALE_MS);
  let db: Db | undefined;

  // Start nearly empty so the tick paces its requests instead of firing a
  // burst of `budget` calls; refills at budget-per-minute thereafter.
  const bucket = new TokenBucket(config.TICK_BUDGET, config.TICK_BUDGET / 60, 5);
  const steam = new SteamClient({
    steamApiKey: config.STEAM_API_KEY,
    baseUrl: config.STEAM_API_BASE,
    timeoutMs: config.REQUEST_TIMEOUT_MS,
    bucket,
  });
  // Shares the tick's token bucket so community fetches stay paced with the
  // rest of the crawl.
  const community = new CommunityClient({
    baseUrl: config.STEAM_COMMUNITY_BASE,
    timeoutMs: config.REQUEST_TIMEOUT_MS,
    bucket,
  });
  const store = new StoreClient({
    baseUrl: config.STEAM_STORE_API_BASE,
    timeoutMs: config.REQUEST_TIMEOUT_MS,
    bucket,
  });

  let crawled = 0;
  let snapshotRows = 0;
  let rescored = 0;
  const crawledAppids: number[] = [];

  try {
    db = await openDb();
    const now = Date.now();
    const due = await db
      .select()
      .from(crawlQueue)
      .where(lte(crawlQueue.nextCrawlAt, now))
      .orderBy(desc(crawlQueue.priorityScore), asc(crawlQueue.nextCrawlAt))
      .limit(config.TICK_BUDGET);

    console.log(`[tick] ${due.length} game(s) due, budget ${config.TICK_BUDGET}`);

    for (const row of due) {
      const startedAt = Date.now();
      try {
        const percentages = await steam.getGlobalAchievementPercentages(row.appid);

        if (percentages.length === 0) {
          // An empty list means the game has no global achievement stats, i.e.
          // no Steam achievements (e.g. Dota 2). Record 0 so it is excluded
          // from libraries; a later successful crawl would overwrite this.
          await db.update(games)
            .set({ totalAchievements: 0, updatedAt: startedAt })
            .where(eq(games.appid, row.appid));
          const failures = row.consecutiveFailures + 1;
          await db.update(crawlQueue)
            .set({
              lastAttemptAt: startedAt,
              consecutiveFailures: failures,
              nextCrawlAt: startedAt + failureBackoffMs(failures),
            })
            .where(eq(crawlQueue.appid, row.appid));
          console.warn(`[tick] appid=${row.appid} returned no achievements`);
          continue;
        }

        snapshotRows += await saveSnapshot(db, row.appid, percentages, startedAt);
        if (config.STEAM_API_KEY) {
          await ensureSchema(db, steam, row.appid, startedAt);
        }
        if (await needsCommunityFill(db, row.appid)) {
          const filled = await refreshCommunityData(
            db,
            community,
            row.appid,
            startedAt,
          );
          if (filled.updated > 0) {
            console.log(
              `[tick] appid=${row.appid} filled ${filled.updated} hidden description(s) from community`,
            );
          }
        }
        const change = await computePctChange(db, row.appid, percentages, startedAt);
        const interval = nextCrawlIntervalMs({
          lastPctChange: change,
          userCount: row.userCount,
        });

        await db.update(games)
          .set({ totalAchievements: percentages.length, updatedAt: startedAt })
          .where(eq(games.appid, row.appid));

        await db.update(crawlQueue)
          .set({
            lastCrawledAt: startedAt,
            lastAttemptAt: startedAt,
            lastPctChange: change,
            consecutiveFailures: 0,
            priorityScore: priorityScore(row.userCount, change),
            nextCrawlAt: startedAt + interval,
          })
          .where(eq(crawlQueue.appid, row.appid));

        crawled += 1;
        crawledAppids.push(row.appid);
        const changeLabel = change === null ? 'first' : `${change.toFixed(3)}pp`;
        console.log(
          `[tick] appid=${row.appid} achievements=${percentages.length} change=${changeLabel} next=${(interval / DAY_MS).toFixed(1)}d`,
        );
      } catch (error) {
        if (error instanceof SteamHttpError && error.status === 429) {
          console.warn('[tick] rate limited by Steam — stopping tick early');
          break;
        }
        if (
          error instanceof SteamHttpError &&
          (error.status === 403 || error.status === 404)
        ) {
          // Steam returns 403 for apps that have no achievement stats at all.
          // Back off hard rather than retrying on the normal failure schedule.
          // Record 0 so the game is known to lack achievements (NULL would mean
          // "not yet crawled" and would still be shown in the library).
          await db.update(games)
            .set({ totalAchievements: 0, updatedAt: startedAt })
            .where(eq(games.appid, row.appid));
          await db.update(crawlQueue)
            .set({
              lastAttemptAt: startedAt,
              nextCrawlAt: startedAt + NO_STATS_RECHECK_MS,
            })
            .where(eq(crawlQueue.appid, row.appid));
          console.warn(
            `[tick] appid=${row.appid} has no achievement stats (HTTP ${error.status}); rechecking in ${NO_STATS_RECHECK_MS / DAY_MS}d`,
          );
          continue;
        }
        const failures = row.consecutiveFailures + 1;
        await db.update(crawlQueue)
          .set({
            lastAttemptAt: startedAt,
            consecutiveFailures: failures,
            nextCrawlAt: startedAt + failureBackoffMs(failures),
          })
          .where(eq(crawlQueue.appid, row.appid));
        console.error(
          `[tick] appid=${row.appid} failed (${failures}): ${(error as Error).message}`,
        );
      }
    }

    if (crawled > 0) {
      const owners = await refreshOwnerBands(db, {
        appids: crawledAppids,
        limit: OWNERS_PER_TICK,
      });
      if (owners.fetched > 0 || owners.failed > 0) {
        console.log(
          `[tick] owner bands: ${owners.fetched} fetched, ${owners.failed} failed, ${owners.skipped} stale`,
        );
      }

      const storeTargets = await missingHeaderImageAppids(db, {
        appids: crawledAppids,
        limit: STORE_IMAGES_PER_TICK,
      });
      let storeResolved = 0;
      for (const appid of storeTargets) {
        const filled = await refreshStoreImage(db, store, appid, Date.now());
        if (filled.updated > 0) storeResolved += 1;
      }
      if (storeTargets.length > 0) {
        console.log(
          `[tick] store images: ${storeResolved} resolved of ${storeTargets.length} checked`,
        );
      }
      const rescore = await rescoreCorpus(db);
      rescored = rescore.achievements;
      console.log(
        `[tick] rescored ${rescore.achievements} achievement(s) across ${rescore.games} game(s)`,
      );
    }

    console.log(`[tick] done: ${crawled} game(s) crawled, ${snapshotRows} snapshot rows`);
    return { due: due.length, crawled, snapshotRows, rescored };
  } finally {
    release();
    if (db) await closeDb(db);
  }
}

const isMain =
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (isMain) {
  runTick().catch((error) => {
    if (error instanceof LockHeldError) {
      console.log(`[tick] skipped: ${error.message}`);
      process.exit(0);
    }
    console.error('[tick] fatal:', error);
    process.exit(1);
  });
}
