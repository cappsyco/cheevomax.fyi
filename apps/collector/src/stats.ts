import { count, desc, eq, isNull, sql } from 'drizzle-orm';
import {
  achievementPctHistory,
  config,
  crawlQueue,
  games,
  openDb,
} from '@cheevomax/shared';

const DAY_MS = 24 * 60 * 60 * 1000;

function show(): void {
  const db = openDb(config.DB_PATH);
  const now = Date.now();

  const gameCount = db.select({ value: count() }).from(games).get()?.value ?? 0;
  const queueCount = db.select({ value: count() }).from(crawlQueue).get()?.value ?? 0;
  const dueCount = db
    .select({ value: count() })
    .from(crawlQueue)
    .where(sql`${crawlQueue.nextCrawlAt} <= ${now}`)
    .all()[0]?.value;
  const snapshotRows =
    db.select({ value: count() }).from(achievementPctHistory).get()?.value ?? 0;
  const distinctGames = db
    .select({ value: sql<number>`count(distinct ${achievementPctHistory.appid})` })
    .from(achievementPctHistory)
    .all()[0]?.value;
  const noStats = db
    .select({ value: count() })
    .from(games)
    .where(isNull(games.totalAchievements))
    .all()[0]?.value;

  console.log('Cheevomax collector — data summary');
  console.log(`  database        ${config.DB_PATH}`);
  console.log(`  games           ${gameCount}`);
  console.log(`  crawl queue     ${queueCount} (${dueCount} due now)`);
  console.log(`  snapshot rows   ${snapshotRows}`);
  console.log(`  games w/ data   ${distinctGames}`);
  console.log(`  games w/o stats ${noStats}`);
  console.log('');

  const recent = db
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
    .limit(10)
    .all();

  console.log('  most recent captures');
  for (const row of recent) {
    const age = ((now - row.capturedAt) / DAY_MS).toFixed(2);
    console.log(
      `    appid=${row.appid} ${(row.name ?? '?').slice(0, 40).padEnd(40)} achievements=${row.rows} age=${age}d`,
    );
  }
}

show();
