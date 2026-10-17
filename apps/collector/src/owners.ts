import { config, openDb } from '@cheevomax/shared';
import { refreshOwnerBands } from './lib/owners';

async function main(): Promise<void> {
  const force = process.argv.includes('--force');
  const limitArg = process.argv.find((a) => a.startsWith('--limit='));
  const limit = limitArg ? Number(limitArg.slice('--limit='.length)) : undefined;

  const db = openDb(config.DB_PATH);
  const result = await refreshOwnerBands(db, {
    force,
    limit: Number.isFinite(limit) ? limit : undefined,
  });
  console.log(
    `[owners] ${result.fetched} fetched, ${result.failed} failed, ${result.skipped} already fresh`,
  );
}

main().catch((error) => {
  console.error('[owners] fatal:', error);
  process.exit(1);
});
