import {
  SteamClient,
  TokenBucket,
  achievementPctHistory,
  config,
  openDb,
} from '@cheevomax/shared';
import { ensureSchema } from './lib/schema';

async function main(): Promise<void> {
  if (!config.STEAM_API_KEY) {
    console.error('[schema] STEAM_API_KEY is required for GetSchemaForGame');
    process.exit(1);
  }

  const db = await openDb();
  const appids = (await db
    .selectDistinct({ appid: achievementPctHistory.appid })
    .from(achievementPctHistory)).map((r) => r.appid);

  const bucket = new TokenBucket(config.TICK_BUDGET, config.TICK_BUDGET / 60, 5);
  const steam = new SteamClient({
    steamApiKey: config.STEAM_API_KEY,
    baseUrl: config.STEAM_API_BASE,
    timeoutMs: config.REQUEST_TIMEOUT_MS,
    bucket,
  });

  const now = Date.now();
  let fetched = 0;
  let skipped = 0;
  let failed = 0;

  for (const appid of appids) {
    const outcome = await ensureSchema(db, steam, appid, now);
    if (outcome === 'fetched') {
      fetched += 1;
      console.log(`[schema] appid=${appid} fetched`);
    } else if (outcome === 'skipped') {
      skipped += 1;
    } else {
      failed += 1;
    }
  }

  console.log(
    `[schema] ${fetched} fetched, ${skipped} fresh, ${failed} failed (${appids.length} games)`,
  );
  await db.$client.end();
}

main().catch((error) => {
  console.error('[schema] fatal:', error);
  process.exit(1);
});
