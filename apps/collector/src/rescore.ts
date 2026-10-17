import { openDb } from '@cheevomax/shared';
import { rescoreCorpus } from './lib/scoring';

async function main(): Promise<void> {
  const db = await openDb();
  const result = await rescoreCorpus(db);
  console.log(
    `[rescore] scored ${result.achievements} achievement(s) across ${result.games} game(s) (${result.updated} row(s) written)`,
  );
  await db.$client.end();
}

main().catch((error) => {
  console.error('[rescore] fatal:', error);
  process.exit(1);
});
