import { config, openDb } from '@cheevomax/shared';
import { pruneNoAchievementGames } from './lib/prune';

function main(): void {
  const db = openDb(config.DB_PATH);
  const result = pruneNoAchievementGames(db);
  console.log(`[prune] marked ${result.marked} game(s) as having no achievements`);
  console.log(`[prune] removed ${result.removed} library row(s)`);
}

main();
