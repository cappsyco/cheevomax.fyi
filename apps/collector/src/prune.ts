import { runCli, withDb } from './lib/cli';
import { pruneNoAchievementGames } from './lib/prune';

async function main(): Promise<void> {
  await withDb(async (db) => {
    const result = await pruneNoAchievementGames(db);
    console.log(`[prune] marked ${result.marked} game(s) as having no achievements`);
    console.log(`[prune] removed ${result.removed} library row(s)`);
  });
}

runCli('prune', main);
