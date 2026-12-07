import {
  achievementStats,
  buildGameDoc,
  buildIdf,
  config,
  DEFAULT_TIERS,
  DIFFICULTY_TIERS,
  type DifficultyTier,
  games,
  TASTE_FLOOR,
  tasteScores,
  tierForScore,
  userAchievements,
  userGameProgress,
  weightDocs,
} from '@cheevomax/shared';
import { and, desc, eq, gt, isNull, max, or, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import type { Deps } from '../deps';
import { headerUrl } from '../format';
import { createRateLimiter, rejectIfLimited } from '../rate-limit';
import {
  advanceLibrarySync,
  getCurrentLibrarySync,
  refreshLibraryGame,
  startLibrarySync,
} from '../sync';
import { requireUser } from './me';

/** Starting a sync asks Steam for the full library, so it is throttled per user. */
const syncStartLimiter = createRateLimiter({ windowMs: 60 * 1000, max: 6 });

type LibraryFilter = 'never' | 'played' | 'all' | 'foryou';

function parseLibraryFilter(raw: unknown): LibraryFilter {
  return raw === 'never' || raw === 'played' || raw === 'foryou' ? raw : 'all';
}

function matchesFilter(filter: LibraryFilter, playtimeMinutes: number): boolean {
  if (filter === 'never') return playtimeMinutes <= 0;
  if (filter === 'played') return playtimeMinutes > 0;
  return true;
}

function tierSum(tier: DifficultyTier) {
  const idx = DEFAULT_TIERS.findIndex((b) => b.tier === tier);
  const band = DEFAULT_TIERS[idx];
  if (!band) return sql<number>`0`;
  const nextMin = DEFAULT_TIERS[idx + 1]?.min;
  if (idx === 0 && nextMin != null) {
    return sql<number>`sum(case when ${achievementStats.finalDifficulty} is not null and ${achievementStats.finalDifficulty} < ${nextMin} then 1 else 0 end)`;
  }
  if (nextMin == null) {
    return sql<number>`sum(case when ${achievementStats.finalDifficulty} >= ${band.min} then 1 else 0 end)`;
  }
  return sql<number>`sum(case when ${achievementStats.finalDifficulty} >= ${band.min} and ${achievementStats.finalDifficulty} < ${nextMin} then 1 else 0 end)`;
}

export function registerLibraryRoutes(app: FastifyInstance, deps: Deps): void {
  app.get('/api/library', async (request, reply) => {
    const user = await requireUser(deps, request, reply);
    if (!user) return;

    const rows = await deps.db
      .select({
        appid: userGameProgress.appid,
        name: games.name,
        headerImage: games.headerImage,
        playtimeMinutes: userGameProgress.playtimeMinutes,
        unlockedCount: userGameProgress.unlockedCount,
        totalCount: userGameProgress.totalCount,
        lastSynced: userGameProgress.lastSynced,
      })
      .from(userGameProgress)
      .leftJoin(games, eq(games.appid, userGameProgress.appid))
      .where(
        and(
          eq(userGameProgress.userId, user.id),
          or(isNull(games.totalAchievements), gt(games.totalAchievements, 0)),
        ),
      )
      .orderBy(desc(userGameProgress.playtimeMinutes));

    reply.send({
      count: rows.length,
      games: rows.map((r) => ({
        appid: r.appid,
        name: r.name ?? `App ${r.appid}`,
        headerUrl: headerUrl(r.appid, r.headerImage),
        playtimeMinutes: r.playtimeMinutes ?? 0,
        unlockedCount: r.unlockedCount ?? 0,
        totalCount: r.totalCount ?? 0,
        completionPct:
          r.totalCount && r.totalCount > 0
            ? Math.round(((r.unlockedCount ?? 0) / r.totalCount) * 100)
            : null,
        lastSynced: r.lastSynced,
      })),
    });
  });

  app.get('/api/library/next-100', async (request, reply) => {
    const user = await requireUser(deps, request, reply);
    if (!user) return;

    const query = request.query as { played?: string; filter?: string };
    const filter = parseLibraryFilter(query.filter ?? query.played);
    const wantTaste = filter === 'foryou';

    const [libRows, lockedAgg, achievementTexts] = await Promise.all([
      deps.db
        .select({
          appid: userGameProgress.appid,
          name: games.name,
          headerImage: games.headerImage,
          iconUrl: games.iconUrl,
          playtimeMinutes: userGameProgress.playtimeMinutes,
          unlockedCount: userGameProgress.unlockedCount,
          totalCount: userGameProgress.totalCount,
        })
        .from(userGameProgress)
        .leftJoin(games, eq(games.appid, userGameProgress.appid))
        .where(
          and(
            eq(userGameProgress.userId, user.id),
            or(isNull(games.totalAchievements), gt(games.totalAchievements, 0)),
          ),
        ),
      deps.db
        .select({
          appid: userAchievements.appid,
          remaining: sql<number>`count(*)`,
          scored: sql<number>`sum(case when ${achievementStats.finalDifficulty} is not null then 1 else 0 end)`,
          totalDifficulty: sql<number>`coalesce(sum(${achievementStats.finalDifficulty}), 0)`,
          maxScore: max(achievementStats.finalDifficulty),
          unobtainable: sql<number>`coalesce(sum(case when ${achievementStats.unobtainableFlag} = 1 then 1 else 0 end), 0)`,
          bronze: tierSum('Bronze'),
          silver: tierSum('Silver'),
          gold: tierSum('Gold'),
          diamond: tierSum('Diamond'),
        })
        .from(userAchievements)
        .leftJoin(
          achievementStats,
          and(
            eq(achievementStats.appid, userAchievements.appid),
            eq(achievementStats.achievementApiName, userAchievements.achievementApiName),
          ),
        )
        .where(and(eq(userAchievements.userId, user.id), eq(userAchievements.unlocked, 0)))
        .groupBy(userAchievements.appid),
      wantTaste
        ? deps.db
            .select({
              appid: userAchievements.appid,
              unlocked: userAchievements.unlocked,
              displayName: achievementStats.displayName,
              description: achievementStats.description,
            })
            .from(userAchievements)
            .innerJoin(
              achievementStats,
              and(
                eq(achievementStats.appid, userAchievements.appid),
                eq(achievementStats.achievementApiName, userAchievements.achievementApiName),
              ),
            )
            .where(eq(userAchievements.userId, user.id))
        : Promise.resolve(null),
    ]);

    const libByAppid = new Map(libRows.map((r) => [r.appid, r]));

    let tasteProfileCount: number | null = null;
    let tasteMatches: Map<number, number> | null = null;
    if (achievementTexts) {
      const byGame = new Map<number, { total: number; unlocked: number; texts: string[] }>();
      for (const r of achievementTexts) {
        let a = byGame.get(r.appid);
        if (!a) {
          a = { total: 0, unlocked: 0, texts: [] };
          byGame.set(r.appid, a);
        }
        a.total += 1;
        if (r.unlocked) a.unlocked += 1;
        a.texts.push(r.displayName ?? '', r.description ?? '');
      }
      const docs = [...byGame.entries()].map(([appid, a]) => buildGameDoc(appid, a.texts));
      const idf = buildIdf(docs);
      const docByAppid = new Map(docs.map((d) => [d.appid, d]));
      const profile = weightDocs(
        [...byGame.entries()]
          .filter(([, a]) => a.total > 0 && a.unlocked === a.total)
          .map(([appid]) => docByAppid.get(appid))
          .filter((d): d is NonNullable<typeof d> => d !== undefined),
        idf,
      );
      const result = tasteScores(profile, weightDocs(docs, idf));
      tasteProfileCount = result.profileCount;
      tasteMatches = result.scores;
    }

    const gamesOut: Array<{
      appid: number;
      name: string;
      headerUrl: string;
      iconUrl: string | null;
      playtimeMinutes: number;
      unlockedCount: number;
      totalCount: number;
      completionPct: number | null;
      remaining: number;
      unscoredRemaining: number;
      totalDifficulty: number;
      hardestTier: DifficultyTier;
      tiers: Record<string, number>;
      match?: number;
    }> = [];
    const unscoredOut: Array<{
      appid: number;
      name: string;
      headerUrl: string;
      playtimeMinutes: number;
      unlockedCount: number;
      totalCount: number;
      completionPct: number | null;
      remaining: number;
      match?: number;
    }> = [];
    let unobtainableHidden = 0;

    for (const row of lockedAgg) {
      const lib = libByAppid.get(row.appid);
      if (!lib) continue;
      const playtime = lib.playtimeMinutes ?? 0;
      if (!matchesFilter(filter, playtime)) continue;

      const remaining = Number(row.remaining);
      const scored = Number(row.scored);
      const unobtainable = Number(row.unobtainable);
      const match = tasteMatches ? (tasteMatches.get(row.appid) ?? 0) : null;
      if (match !== null && match < TASTE_FLOOR) continue;
      const base = {
        appid: row.appid,
        name: lib.name ?? `App ${row.appid}`,
        headerUrl: headerUrl(row.appid, lib.headerImage),
        iconUrl: lib.iconUrl ?? null,
        playtimeMinutes: playtime,
        unlockedCount: lib.unlockedCount ?? 0,
        totalCount: lib.totalCount ?? 0,
        completionPct:
          lib.totalCount && lib.totalCount > 0
            ? Math.round(((lib.unlockedCount ?? 0) / lib.totalCount) * 100)
            : null,
        remaining,
        ...(match !== null ? { match } : {}),
      };

      if (unobtainable > 0) {
        unobtainableHidden += 1;
        continue;
      }
      if (scored === 0) {
        unscoredOut.push(base);
        continue;
      }

      gamesOut.push({
        ...base,
        unscoredRemaining: remaining - scored,
        totalDifficulty: Number(row.totalDifficulty),
        hardestTier: tierForScore(Number(row.maxScore ?? 0)),
        tiers: {
          Bronze: Number(row.bronze),
          Silver: Number(row.silver),
          Gold: Number(row.gold),
          Diamond: Number(row.diamond),
        },
      });
    }

    const gateRank = (g: { hardestTier: DifficultyTier }): number =>
      DIFFICULTY_TIERS.indexOf(g.hardestTier);
    gamesOut.sort(
      (a, b) =>
        gateRank(a) - gateRank(b) ||
        a.totalDifficulty - b.totalDifficulty ||
        a.remaining - b.remaining ||
        (b.completionPct ?? -1) - (a.completionPct ?? -1) ||
        (b.match ?? 0) - (a.match ?? 0) ||
        a.name.localeCompare(b.name),
    );
    unscoredOut.sort((a, b) => a.name.localeCompare(b.name));

    const lockedAppids = new Set(lockedAgg.map((r) => r.appid));
    let completedCount = 0;
    for (const lib of libRows) {
      const playtime = lib.playtimeMinutes ?? 0;
      if (!matchesFilter(filter, playtime)) continue;
      if (lockedAppids.has(lib.appid)) continue;
      if ((lib.totalCount ?? 0) > 0 && (lib.unlockedCount ?? 0) >= (lib.totalCount ?? 0)) {
        completedCount += 1;
      }
    }

    reply.send({
      filter,
      count: gamesOut.length,
      games: gamesOut,
      unscoredGames: unscoredOut,
      completedCount,
      unobtainableHidden,
      ...(tasteProfileCount !== null
        ? { profileCount: tasteProfileCount, matchFloor: TASTE_FLOOR }
        : {}),
    });
  });

  app.post('/api/library/sync', async (request, reply) => {
    const user = await requireUser(deps, request, reply);
    if (!user) return;
    if (rejectIfLimited(syncStartLimiter, String(user.id), reply)) return;

    const query = request.query as { mode?: string };
    const result = await startLibrarySync(
      deps.db,
      deps.steam,
      user.id,
      user.steamId,
      query.mode === 'full' ? 'full' : 'delta',
    );

    reply.send(result);
  });

  app.post<{ Params: { appid: string } }>(
    '/api/library/games/:appid/refresh',
    async (request, reply) => {
      const user = await requireUser(deps, request, reply);
      if (!user) return;

      const appid = Number(request.params.appid);
      if (!Number.isInteger(appid) || appid <= 0) {
        reply.code(400).send({ error: 'invalid appid' });
        return;
      }

      const result = await refreshLibraryGame(deps.db, deps.steam, user.id, user.steamId, appid);
      if (!result) {
        reply.code(404).send({ error: 'game not in library' });
        return;
      }
      reply.send({ appid, ...result });
    },
  );

  app.get('/api/library/sync/current', async (request, reply) => {
    const user = await requireUser(deps, request, reply);
    if (!user) return;
    reply.send(await getCurrentLibrarySync(deps.db, user.id));
  });

  app.post<{ Params: { jobId: string } }>(
    '/api/library/sync/:jobId/next',
    async (request, reply) => {
      const user = await requireUser(deps, request, reply);
      if (!user) return;

      const progress = await advanceLibrarySync(
        deps.db,
        deps.steam,
        deps.store,
        deps.community,
        user.id,
        request.params.jobId,
        config.LIBRARY_SYNC_BATCH_SIZE,
      );
      if (!progress) {
        reply.code(404).send({ error: 'sync job not found or expired' });
        return;
      }
      reply.send(progress);
    },
  );
}
