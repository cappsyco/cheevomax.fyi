import { openDb } from '@cheevomax/shared';
import { refreshOwnerBands } from './lib/owners';

async function main(): Promise<void> {
  const force = process.argv.includes('--force');
  const limitArg = process.argv.find((a) => a.startsWith('--limit='));
  const limit = limitArg ? Number(limitArg.slice('--limit='.length)) : undefined;

  const db = await openDb();
  try {
    const result = await refreshOwnerBands(db, {
      force,
      limit: Number.isFinite(limit) ? limit : undefined,
    });
    console.log(
      `[owners] ${result.fetched} fetched, ${result.failed} failed, ${result.skipped} already fresh`,
    );
  } finally {
    await db.$client.end();
  }
}

main().catch((error) => {
  console.error('[owners] fatal:', error);
  process.exit(1);
});
