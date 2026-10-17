import { openDb } from '@cheevomax/shared';
import { pruneNoAchievementGames } from './lib/prune';

async function main(): Promise<void> {
  const db = await openDb();
  const result = await pruneNoAchievementGames(db);
  console.log(`[prune] marked ${result.marked} game(s) as having no achievements`);
  console.log(`[prune] removed ${result.removed} library row(s)`);
  await db.$client.end();
}

main().catch((error) => {
  console.error('[prune] fatal:', error);
  process.exit(1);
});
