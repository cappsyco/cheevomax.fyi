import { closeDb, type Db, openDb } from '@cheevomax/shared';

/** Parse `--limit=N` from CLI arguments; null when absent or invalid. */
export function parseLimit(argv: string[]): number | null {
  const arg = argv.find((a) => a.startsWith('--limit='));
  if (!arg) return null;
  const value = Number(arg.slice('--limit='.length));
  return Number.isInteger(value) && value > 0 ? value : null;
}

/** Run a collector command, logging failures with the command name. */
export function runCli(name: string, main: () => Promise<void>): void {
  main().catch((error) => {
    console.error(`[${name}] fatal:`, error);
    process.exit(1);
  });
}

/** Open the database, run `fn`, and always close the pool. */
export async function withDb<T>(fn: (db: Db) => Promise<T>): Promise<T> {
  const db = await openDb();
  try {
    return await fn(db);
  } finally {
    await closeDb(db);
  }
}
