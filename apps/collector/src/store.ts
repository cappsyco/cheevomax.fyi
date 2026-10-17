import {
  StoreClient,
  TokenBucket,
  config,
  openDb,
} from '@cheevomax/shared';
import { missingHeaderImageAppids, refreshStoreImage } from './lib/store';

// Store appdetails is rate limited (~200 requests / 5 min); pace under it.
const RATE_PER_SECOND = 0.5;
const BURST = 5;

function parseLimit(argv: string[]): number | null {
  const arg = argv.find((a) => a.startsWith('--limit='));
  if (!arg) return null;
  const value = Number(arg.slice('--limit='.length));
  return Number.isInteger(value) && value > 0 ? value : null;
}

async function main(): Promise<void> {
  const db = await openDb();
  const limit = parseLimit(process.argv.slice(2));

  const candidates = await missingHeaderImageAppids(db);
  const targets = limit ? candidates.slice(0, limit) : candidates;
  console.log(
    `[store] ${candidates.length} game(s) missing header image` +
      (limit ? `, processing ${targets.length}` : ''),
  );

  const bucket = new TokenBucket(BURST, RATE_PER_SECOND, BURST);
  const store = new StoreClient({
    baseUrl: config.STEAM_STORE_API_BASE,
    timeoutMs: config.REQUEST_TIMEOUT_MS,
    bucket,
  });

  let resolved = 0;
  let none = 0;
  let failed = 0;

  for (let i = 0; i < targets.length; i += 1) {
    const appid = targets[i]!;
    const result = await refreshStoreImage(db, store, appid, Date.now());
    if (result.failed > 0) {
      failed += 1;
      console.warn(`[store] appid=${appid} failed`);
    } else if (result.updated > 0) {
      resolved += 1;
    } else {
      none += 1;
    }
    if ((i + 1) % 50 === 0) {
      console.log(
        `[store] ${i + 1}/${targets.length} games, ${resolved} resolved, ${none} without image`,
      );
    }
  }

  const remaining = (await missingHeaderImageAppids(db)).length;
  console.log(
    `[store] done: ${resolved} resolved, ${none} without image, ${failed} failed`,
  );
  console.log(`[store] games still unchecked: ${remaining}`);
  await db.$client.end();
}

main().catch((error) => {
  console.error('[store] fatal:', error);
  process.exit(1);
});
