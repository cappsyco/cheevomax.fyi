import { type Db, gamePlayerEstimates, games } from '@cheevomax/shared';
import { inArray } from 'drizzle-orm';

const STEAMSPY_BASE = 'https://steamspy.com/api.php';
const OWNER_TTL_MS = 30 * 24 * 60 * 60 * 1000;
// SteamSpy asks for <= 1 req/sec sustained (4/sec hard ceiling).
const REQUEST_SPACING_MS = 1100;

export interface OwnerBand {
  ownersText: string;
  low: number;
  high: number;
}

/** Parse a SteamSpy owners string like "10,000,000 .. 20,000,000". */
export function parseOwnerBand(owners: string): OwnerBand | null {
  const [rawLow, rawHigh] = owners.split('..');
  const low = Number((rawLow ?? '').replace(/[^0-9]/g, ''));
  const high = Number((rawHigh ?? '').replace(/[^0-9]/g, ''));
  if (!Number.isFinite(low) || low <= 0) return null;
  return { ownersText: owners.trim(), low, high: Number.isFinite(high) ? high : low };
}

/** How much to trust a band: narrow bands are more informative. */
function bandConfidence(band: OwnerBand): number {
  const ratio = band.high / band.low;
  if (ratio <= 1.5) return 0.9;
  if (ratio <= 2.5) return 0.8;
  if (ratio <= 5) return 0.7;
  return 0.6;
}

export async function fetchOwnerBand(appid: number, timeoutMs: number): Promise<OwnerBand | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(`${STEAMSPY_BASE}?request=appdetails&appid=${appid}`, {
      signal: controller.signal,
    });
    if (!response.ok) return null;
    const json = (await response.json()) as { owners?: string };
    if (!json.owners) return null;
    return parseOwnerBand(json.owners);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export interface RefreshResult {
  fetched: number;
  skipped: number;
  failed: number;
}

/**
 * Refresh SteamSpy owner bands for the given appids (or every game if omitted).
 * Only fetches appids whose estimate is missing or older than 30 days, unless
 * `force` is set. Best-effort: individual failures are logged and skipped.
 */
export async function refreshOwnerBands(
  db: Db,
  options: { appids?: number[]; force?: boolean; timeoutMs?: number; limit?: number } = {},
): Promise<RefreshResult> {
  const now = Date.now();
  const timeoutMs = options.timeoutMs ?? 15_000;

  const existing = new Map<number, number | null>();
  if (options.appids && options.appids.length > 0) {
    const rows = await db
      .select({ appid: gamePlayerEstimates.appid, computedAt: gamePlayerEstimates.computedAt })
      .from(gamePlayerEstimates)
      .where(inArray(gamePlayerEstimates.appid, options.appids));
    for (const r of rows) existing.set(r.appid, r.computedAt);
  } else if (!options.force) {
    const rows = await db
      .select({ appid: gamePlayerEstimates.appid, computedAt: gamePlayerEstimates.computedAt })
      .from(gamePlayerEstimates);
    for (const r of rows) existing.set(r.appid, r.computedAt);
  }

  const candidates =
    options.appids ?? (await db.select({ appid: games.appid }).from(games)).map((r) => r.appid);

  const due = candidates.filter((appid) => {
    if (options.force) return true;
    const at = existing.get(appid);
    return at == null || now - at > OWNER_TTL_MS;
  });

  const limited = options.limit != null ? due.slice(0, options.limit) : due;

  let fetched = 0;
  let failed = 0;
  for (let i = 0; i < limited.length; i++) {
    const appid = limited[i]!;
    const band = await fetchOwnerBand(appid, timeoutMs);
    if (!band) {
      failed += 1;
    } else {
      await db
        .insert(gamePlayerEstimates)
        .values({
          appid,
          estimatedPlayers: band.low,
          method: 'steamspy_band',
          confidence: bandConfidence(band),
          computedAt: now,
        })
        .onDuplicateKeyUpdate({
          set: {
            estimatedPlayers: band.low,
            method: 'steamspy_band',
            confidence: bandConfidence(band),
            computedAt: now,
          },
        });
      fetched += 1;
    }
    if (i < limited.length - 1) await sleep(REQUEST_SPACING_MS);
  }

  return { fetched, skipped: candidates.length - due.length, failed };
}

/** Read the estimated owner lower bound for a set of appids. */
export async function loadOwnerLows(db: Db, appids?: number[]): Promise<Map<number, number>> {
  const query = db
    .select({
      appid: gamePlayerEstimates.appid,
      estimatedPlayers: gamePlayerEstimates.estimatedPlayers,
    })
    .from(gamePlayerEstimates);
  const rows =
    appids && appids.length > 0
      ? await query.where(inArray(gamePlayerEstimates.appid, appids))
      : await query;
  const map = new Map<number, number>();
  for (const r of rows) {
    if (r.estimatedPlayers != null) map.set(r.appid, r.estimatedPlayers);
  }
  return map;
}
