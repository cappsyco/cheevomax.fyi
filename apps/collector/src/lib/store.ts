import { type Db, games, type StoreClient } from '@cheevomax/shared';
import { and, asc, eq, inArray, isNull } from 'drizzle-orm';

export interface StoreFillResult {
  fetched: number;
  updated: number;
  failed: number;
}

/**
 * Appids whose header art has never been resolved. We use NULL to mean
 * "not yet checked" and the empty string to mean "checked, no store image" so
 * that a game with genuinely no banner is not refetched on every tick.
 */
export async function missingHeaderImageAppids(
  db: Db,
  opts: { appids?: number[]; limit?: number } = {},
): Promise<number[]> {
  const conditions = [isNull(games.headerImage)];
  if (opts.appids && opts.appids.length > 0) {
    conditions.push(inArray(games.appid, opts.appids));
  }

  const base = db
    .select({ appid: games.appid })
    .from(games)
    .where(and(...conditions))
    .orderBy(asc(games.appid));

  const rows = opts.limit ? await base.limit(opts.limit) : await base;
  return rows.map((r) => r.appid);
}

/**
 * Resolve a single game's header image from the store API and persist it onto
 * `games.header_image`. Best-effort: failures are reported, never thrown, so a
 * store miss cannot break the crawl.
 */
export async function refreshStoreImage(
  db: Db,
  store: StoreClient,
  appid: number,
  now: number,
): Promise<StoreFillResult> {
  let details: Awaited<ReturnType<typeof store.getAppDetails>>;
  try {
    details = await store.getAppDetails(appid);
  } catch {
    return { fetched: 0, updated: 0, failed: 1 };
  }

  if (!details?.headerImage) {
    // Record that we checked so we don't retry forever.
    await db.update(games).set({ headerImage: '', updatedAt: now }).where(eq(games.appid, appid));
    return { fetched: 1, updated: 0, failed: 0 };
  }

  await db
    .update(games)
    .set({ headerImage: details.headerImage, updatedAt: now })
    .where(eq(games.appid, appid));
  return { fetched: 1, updated: 1, failed: 0 };
}
