import { and, count, eq, isNull } from 'drizzle-orm';
import {
  CommunityClient,
  TokenBucket,
  achievementStats,
  config,
  openDb,
} from '@cheevomax/shared';
import { needsCommunityFill, refreshCommunityData } from './lib/community';

// Community pages are large HTML documents; pace conservatively.
const RATE_PER_SECOND = 0.5;
const BURST = 5;

function parseLimit(argv: string[]): number | null {
  const arg = argv.find((a) => a.startsWith('--limit='));
  if (!arg) return null;
  const value = Number(arg.slice('--limit='.length));
  return Number.isInteger(value) && value > 0 ? value : null;
}

async function main(): Promise<void> {
  const db = openDb(config.DB_PATH);
  const limit = parseLimit(process.argv.slice(2));
  const now = Date.now();

  const candidates = db
    .select({ appid: achievementStats.appid })
    .from(achievementStats)
    .where(
      and(eq(achievementStats.hidden, 1), isNull(achievementStats.description)),
    )
    .groupBy(achievementStats.appid)
    .all()
    .map((r) => r.appid)
    .filter((appid) => needsCommunityFill(db, appid));

  const targets = limit ? candidates.slice(0, limit) : candidates;
  console.log(
    `[community] ${candidates.length} game(s) missing hidden descriptions` +
      (limit ? `, processing ${targets.length}` : ''),
  );

  const bucket = new TokenBucket(BURST, RATE_PER_SECOND, BURST);
  const community = new CommunityClient({
    baseUrl: config.STEAM_COMMUNITY_BASE,
    timeoutMs: config.REQUEST_TIMEOUT_MS,
    bucket,
  });

  let updatedTotal = 0;
  let filled = 0;
  let failed = 0;

  for (let i = 0; i < targets.length; i += 1) {
    const appid = targets[i]!;
    const result = await refreshCommunityData(db, community, appid, Date.now());
    if (result.failed > 0) {
      failed += 1;
      console.warn(`[community] appid=${appid} failed`);
    } else if (result.updated > 0) {
      filled += 1;
      updatedTotal += result.updated;
    }
    if ((i + 1) % 25 === 0) {
      console.log(
        `[community] ${i + 1}/${targets.length} games, ${updatedTotal} descriptions filled`,
      );
    }
  }

  const remaining = db
    .select({ n: count() })
    .from(achievementStats)
    .where(
      and(eq(achievementStats.hidden, 1), isNull(achievementStats.description)),
    )
    .get()?.n;

  console.log(
    `[community] done: ${filled} game(s) filled (${updatedTotal} descriptions), ${failed} failed`,
  );
  console.log(`[community] hidden without description remaining: ${remaining ?? 0}`);
}

main().catch((error) => {
  console.error('[community] fatal:', error);
  process.exit(1);
});
