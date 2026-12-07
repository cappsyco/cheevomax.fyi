import { achievementPctHistory, closeDb, type Db, games, openDb } from '@cheevomax/shared';
import { and, desc, eq, sql } from 'drizzle-orm';

// Throwaway Day-2 validation spike (docs/history/implementation-guidance.md).
// Tests the two assumptions the project plan rests on:
//   S1 — does conditional rarity (gate = most-unlocked achievement) reorder
//        achievements?
//   S7 — can player counts be reconstructed from global percentages?
// Run: pnpm --filter @cheevomax/collector spike [gameCount]

const GAME_COUNT = Number(process.argv[2] ?? 20);

interface Achievement {
  apiName: string;
  pct: number;
}

interface GameSample {
  appid: number;
  name: string;
  capturedAt: number;
  achievements: Achievement[];
}

async function latestPerAppid(db: Db) {
  return db
    .select({
      appid: achievementPctHistory.appid,
      name: games.name,
      capturedAt: sql<number>`max(${achievementPctHistory.capturedAt})`,
      achCount: sql<number>`count(distinct ${achievementPctHistory.achievementApiName})`,
    })
    .from(achievementPctHistory)
    .leftJoin(games, eq(games.appid, achievementPctHistory.appid))
    .groupBy(achievementPctHistory.appid)
    .orderBy(desc(sql`count(distinct ${achievementPctHistory.achievementApiName})`))
    .limit(GAME_COUNT);
}

async function loadGame(db: Db, appid: number, capturedAt: number): Promise<Achievement[]> {
  return db
    .select({
      apiName: achievementPctHistory.achievementApiName,
      pct: achievementPctHistory.globalPct,
    })
    .from(achievementPctHistory)
    .where(
      and(eq(achievementPctHistory.appid, appid), eq(achievementPctHistory.capturedAt, capturedAt)),
    );
}

function rank(values: Achievement[]): Map<string, number> {
  const sorted = [...values].sort((a, b) => b.pct - a.pct);
  const positions = new Map<string, number>();
  for (const [i, a] of sorted.entries()) positions.set(a.apiName, i + 1);
  return positions;
}

function spearmanOf(rawA: Map<string, number>, condA: Map<string, number>): number {
  const n = rawA.size;
  let d2 = 0;
  for (const [name, r] of rawA) {
    const c = condA.get(name)!;
    d2 += (r - c) ** 2;
  }
  return 1 - (6 * d2) / (n * (n * n - 1));
}

// --- S7: minimal consistent denominator -------------------------------------
// Valve rounds global percentages to one decimal (verified: "83.7"). The true
// denominator N satisfies |round(c_i/N*100) - p_i| <= 0.05 for integer counts
// c_i. The minimal such N is the only reconstructable value; every multiple of
// it (in particular N+1000k) also fits, so N <= 1000 always.
function minimalDenominator(values: Achievement[]): { min: number; tol: number } | null {
  for (let n = 1; n <= 1000; n++) {
    const tol = n / 2000; // half of one-decimal rounding in count space
    let ok = true;
    for (const { pct } of values) {
      const x = (n * pct) / 100;
      const frac = x - Math.floor(x);
      const dist = Math.min(frac, 1 - frac);
      if (dist > tol) {
        ok = false;
        break;
      }
    }
    if (ok) return { min: n, tol };
  }
  return null;
}

async function steamspyOwners(appid: number): Promise<{ owners: string; low: number } | null> {
  try {
    const res = await fetch(`https://steamspy.com/api.php?request=appdetails&appid=${appid}`, {
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) return null;
    const json = (await res.json()) as { owners?: string };
    if (!json.owners) return null;
    const low = Number(json.owners.split('..')[0]!.replace(/[^0-9]/g, ''));
    return { owners: json.owners, low };
  } catch {
    return null;
  }
}

async function main(): Promise<void> {
  const db = await openDb();
  const head = await latestPerAppid(db);

  console.log('S1 / S7 VALIDATION SPIKE');
  console.log(`sample: ${head.length} games with the most achievements\n`);

  const samples: GameSample[] = [];
  for (const g of head) {
    const achievements = await loadGame(db, g.appid, g.capturedAt);
    if (achievements.length < 5) continue;
    samples.push({
      appid: g.appid,
      name: g.name ?? `appid ${g.appid}`,
      capturedAt: g.capturedAt,
      achievements,
    });
  }

  // ---- S1a: within-game displacement ----
  console.log('S1a — WITHIN-GAME rank displacement (raw pct vs pct/gate)');
  let allZero = true;
  for (const s of samples) {
    const gate = Math.max(...s.achievements.map((a) => a.pct));
    const raw = rank(s.achievements);
    const cond = rank(s.achievements.map((a) => ({ ...a, pct: a.pct / gate })));
    const rho = spearmanOf(raw, cond);
    const moved = [...raw].filter(([n, r]) => Math.abs(r - cond.get(n)!) > 0).length;
    if (moved !== 0 || Number.isNaN(rho)) allZero = false;
    const gatePct = s.achievements.find((a) => a.pct === gate)!.pct;
    console.log(
      `  ${s.name.slice(0, 34).padEnd(34)} n=${String(s.achievements.length).padStart(4)} gate=${gatePct.toFixed(1)}% moved=${moved} rho=${rho.toFixed(4)}`,
    );
  }
  console.log(
    allZero
      ? '  => VERDICT: gate=max% is a monotonic transform; zero reordering by construction.\n'
      : '  => unexpected reordering detected.\n',
  );

  // ---- S1b: cross-game pooled displacement ----
  console.log('S1b — CROSS-GAME pooled rank displacement (all achievements pooled)');
  const pooled: Array<{ key: string; raw: number; cond: number }> = [];
  for (const s of samples) {
    const gate = Math.max(...s.achievements.map((a) => a.pct));
    for (const a of s.achievements) {
      pooled.push({ key: `${s.appid}:${a.apiName}`, raw: a.pct, cond: a.pct / gate });
    }
  }
  const rankBy = (sel: (x: (typeof pooled)[number]) => number): Map<string, number> => {
    const m = new Map<string, number>();
    const ranked = [...pooled].sort((a, b) => sel(b) - sel(a));
    for (const [i, x] of ranked.entries()) m.set(x.key, i + 1);
    return m;
  };
  const rawPooled = rankBy((x) => x.raw);
  const condPooled = rankBy((x) => x.cond);
  const rhoPooled = spearmanOf(rawPooled, condPooled);
  const movedPooled = [...rawPooled].filter(
    ([k, r]) => Math.abs(r - condPooled.get(k)!) > 10,
  ).length;
  console.log(`  pooled achievements      ${pooled.length}`);
  console.log(`  pooled Spearman rho      ${rhoPooled.toFixed(4)}`);
  console.log(
    `  moved > 10 positions     ${movedPooled} (${((100 * movedPooled) / pooled.length).toFixed(1)}%)`,
  );
  console.log('  => S1 reorders ACROSS games, not within a game.\n');

  // ---- S7 ----
  console.log('S7 — player-count reconstruction from ONE-DECIMAL percentages');
  console.log(
    '  appid   name                              ach  minDenom  steamspyLow      low/minDenom',
  );
  let pass = 0;
  let checked = 0;
  for (const s of samples) {
    const rec = minimalDenominator(s.achievements);
    const spy = await steamspyOwners(s.appid);
    const minDenom = rec?.min ?? 0;
    const low = spy?.low ?? 0;
    const ratio = minDenom > 0 && low > 0 ? low / minDenom : NaN;
    if (spy) checked++;
    if (ratio >= 0.5 && ratio <= 2) pass++;
    console.log(
      `  ${String(s.appid).padEnd(7)} ${s.name.slice(0, 33).padEnd(33)} ${String(s.achievements.length).padStart(4)} ${String(minDenom).padStart(9)} ${String(low).padStart(13)} ${Number.isNaN(ratio) ? 'n/a' : ratio.toExponential(2).padStart(16)}`,
    );
  }
  console.log(
    `\n  => ${pass}/${checked} games within 2x of SteamSpy band. VERDICT: ${
      pass / Math.max(checked, 1) >= 0.6
        ? 'reconstruction usable'
        : 'S7 reconstruction FAILS — denominator is only known up to ~1000x, useless vs real player bases.'
    }`,
  );
  console.log(`  (one-decimal rounding caps reconstructable denominator at ~1000 for every game)`);
  await closeDb(db);
}

main().catch((error) => {
  console.error('[spike] fatal:', error);
  process.exit(1);
});
