import { config, StoreClient, TokenBucket } from '@cheevomax/shared';
import { parseLimit, runCli, withDb } from './lib/cli';
import { missingHeaderImageAppids, refreshStoreImage } from './lib/store';

// Store appdetails is rate limited (~200 requests / 5 min); pace under it.
const RATE_PER_SECOND = 0.5;
const BURST = 5;

async function main(): Promise<void> {
  const limit = parseLimit(process.argv.slice(2));

  await withDb(async (db) => {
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
    console.log(`[store] done: ${resolved} resolved, ${none} without image, ${failed} failed`);
    console.log(`[store] games still unchecked: ${remaining}`);
  });
}

runCli('store', main);
