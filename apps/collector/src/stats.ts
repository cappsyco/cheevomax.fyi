import { achievementPctHistory, config, crawlQueue, games } from '@cheevomax/shared';
import { count, desc, eq, isNull, sql } from 'drizzle-orm';
import { runCli, withDb } from './lib/cli';

const DAY_MS = 24 * 60 * 60 * 1000;

async function main(): Promise<void> {
  await withDb(async (db) => {
    const now = Date.now();

    const gameCount = (await db.select({ value: count() }).from(games))[0]?.value ?? 0;
    const queueCount = (await db.select({ value: count() }).from(crawlQueue))[0]?.value ?? 0;
    const dueCount = (
      await db
        .select({ value: count() })
        .from(crawlQueue)
        .where(sql`${crawlQueue.nextCrawlAt} <= ${now}`)
    )[0]?.value;
    const snapshotRows =
      (await db.select({ value: count() }).from(achievementPctHistory))[0]?.value ?? 0;
    const distinctGames = (
      await db
        .select({ value: sql<number>`count(distinct ${achievementPctHistory.appid})` })
        .from(achievementPctHistory)
    )[0]?.value;
    const noStats = (
      await db.select({ value: count() }).from(games).where(isNull(games.totalAchievements))
    )[0]?.value;

    console.log('Cheevomax collector — data summary');
    console.log(`  database        ${config.MYSQL_HOST}/${config.MYSQL_DATABASE}`);
    console.log(`  games           ${gameCount}`);
    console.log(`  crawl queue     ${queueCount} (${dueCount} due now)`);
    console.log(`  snapshot rows   ${snapshotRows}`);
    console.log(`  games w/ data   ${distinctGames}`);
    console.log(`  games w/o stats ${noStats}`);
    console.log('');

    const recent = await db
      .select({
        appid: achievementPctHistory.appid,
        name: games.name,
        capturedAt: achievementPctHistory.capturedAt,
        rows: count(),
      })
      .from(achievementPctHistory)
      .leftJoin(games, eq(games.appid, achievementPctHistory.appid))
      .groupBy(achievementPctHistory.appid, achievementPctHistory.capturedAt)
      .orderBy(desc(achievementPctHistory.capturedAt))
      .limit(10);

    console.log('  most recent captures');
    for (const row of recent) {
      const age = ((now - row.capturedAt) / DAY_MS).toFixed(2);
      console.log(
        `    appid=${row.appid} ${(row.name ?? '?').slice(0, 40).padEnd(40)} achievements=${row.rows} age=${age}d`,
      );
    }
  });
}

runCli('stats', main);
