import { closeDb, crawlQueue, games, openDb } from '@cheevomax/shared';

// SteamSpy's top* endpoints currently all return the same payload (its API has
// degraded), so these two requests overlap heavily. Kept as separate sources so
// that if SteamSpy recovers, we automatically pick up the extra games again.
// Bootstrap breadth beyond ~100 games will need a curated list (see docs).
const STEAMSPY_SOURCES = ['top100in2weeks', 'top100forever'] as const;
const STEAMSPY_BASE = 'https://steamspy.com/api.php';

interface SteamSpyGame {
  appid?: number;
  name?: string;
}

async function fetchSteamSpy(request: string): Promise<SteamSpyGame[]> {
  const url = new URL(STEAMSPY_BASE);
  url.searchParams.set('request', request);

  const response = await fetch(url, { signal: AbortSignal.timeout(20_000) });
  if (!response.ok) {
    throw new Error(`SteamSpy ${request} responded ${response.status}`);
  }

  const payload = (await response.json()) as Record<string, SteamSpyGame>;
  return Object.values(payload);
}

async function seed(): Promise<void> {
  const db = await openDb();
  try {
    const now = Date.now();

    const collected = new Map<number, string>();
    for (const source of STEAMSPY_SOURCES) {
      const gamesFromSource = await fetchSteamSpy(source);
      for (const game of gamesFromSource) {
        if (typeof game.appid !== 'number') continue;
        if (!collected.has(game.appid)) {
          collected.set(game.appid, game.name ?? `appid ${game.appid}`);
        }
      }
      console.log(`[seed] ${source}: ${gamesFromSource.length} game(s)`);
    }

    let newGames = 0;
    let queued = 0;

    await db.transaction(async (tx) => {
      for (const [appid, name] of collected) {
        const inserted = await tx
          .insert(games)
          .values({ appid, name, createdAt: now, updatedAt: now })
          .onDuplicateKeyUpdate({ set: { name, updatedAt: now } });
        if (inserted[0].affectedRows === 1) newGames += 1;

        const queuedRow = await tx
          .insert(crawlQueue)
          .ignore()
          .values({
            appid,
            source: 'bootstrap',
            userCount: 0,
            priorityScore: 0,
            nextCrawlAt: now,
            addedAt: now,
          });
        if (queuedRow[0].affectedRows > 0) queued += 1;
      }
    });

    console.log(`[seed] ${collected.size} unique game(s), ${newGames} new, ${queued} queued`);
  } finally {
    await closeDb(db);
  }
}

seed().catch((error) => {
  console.error('[seed] fatal:', error);
  process.exit(1);
});
