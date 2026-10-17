import { config, openDb } from '@cheevomax/shared';
import { rescoreCorpus } from './lib/scoring';

function main(): void {
  const db = openDb(config.DB_PATH);
  const result = rescoreCorpus(db);
  console.log(
    `[rescore] scored ${result.achievements} achievement(s) across ${result.games} game(s) (${result.updated} row(s) written)`,
  );
}

try {
  main();
} catch (error) {
  console.error('[rescore] fatal:', error);
  process.exit(1);
}
