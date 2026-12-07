import { runCli, withDb } from './lib/cli';
import { rescoreCorpus } from './lib/scoring';

async function main(): Promise<void> {
  await withDb(async (db) => {
    const result = await rescoreCorpus(db);
    console.log(
      `[rescore] scored ${result.achievements} achievement(s) across ${result.games} game(s) (${result.updated} row(s) written)`,
    );
  });
}

runCli('rescore', main);
