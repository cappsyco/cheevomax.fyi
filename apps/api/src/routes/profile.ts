import type { FastifyInstance } from 'fastify';
import { and, desc, eq, gt, isNotNull, isNull, or, sql, type SQL } from 'drizzle-orm';
import {
  achievementStats,
  DEFAULT_TIERS,
  games,
  tierForScore,
  userAchievements,
  userGameProgress,
  type DifficultyTier,
} from '@cheevomax/shared';
import { requireUser } from './me';
import type { Deps } from '../deps';

function tierBands(): Array<{ tier: DifficultyTier; min: number; nextMin: number | null }> {
  return DEFAULT_TIERS.map((band, idx) => ({
    tier: band.tier,
    min: band.min,
    nextMin: DEFAULT_TIERS[idx + 1]?.min ?? null,
  }));
}

/**
 * Account dashboard: totals, completion progress, the tier breakdown of the
 * user's unlocked achievements, and a marquee "rarest unlock". Kept separate
 * from /api/library so the dashboard is a single focused query set.
 */
export function registerProfileRoutes(app: FastifyInstance, deps: Deps): void {
  app.get('/api/profile', async (request, reply) => {
    const user = await requireUser(deps, request, reply);
    if (!user) return;

    const [libraryRow] = await deps.db
      .select({
        games: sql<number>`count(*)`,
        playtimeMinutes: sql<number>`coalesce(sum(${userGameProgress.playtimeMinutes}), 0)`,
        unlocked: sql<number>`coalesce(sum(${userGameProgress.unlockedCount}), 0)`,
        totalAchievements: sql<number>`coalesce(sum(${userGameProgress.totalCount}), 0)`,
      })
      .from(userGameProgress)
      .leftJoin(games, eq(games.appid, userGameProgress.appid))
      .where(
        and(
          eq(userGameProgress.userId, user.id),
          or(isNull(games.totalAchievements), gt(games.totalAchievements, 0)),
        ),
      );

    // Games where every tracked achievement is unlocked.
    const [completedRow] = await deps.db
      .select({ n: sql<number>`count(*)` })
      .from(
        deps.db
          .select({ appid: userAchievements.appid })
          .from(userAchievements)
          .where(eq(userAchievements.userId, user.id))
          .groupBy(userAchievements.appid)
          .having(
            and(
              sql`count(*) > 0`,
              sql`sum(${userAchievements.unlocked}) = count(*)`,
            ),
          )
          .as('completed'),
      );

    // Tier breakdown of the user's *unlocked* achievements.
    const tierRows = await deps.db
      .select({
        tier: sql<DifficultyTier>`case
          when ${achievementStats.finalDifficulty} < ${DEFAULT_TIERS[1]?.min ?? 40} then 'Bronze'
          when ${achievementStats.finalDifficulty} < ${DEFAULT_TIERS[2]?.min ?? 70} then 'Silver'
          when ${achievementStats.finalDifficulty} < ${DEFAULT_TIERS[3]?.min ?? 90} then 'Gold'
          else 'Diamond' end`,
        n: sql<number>`count(*)`,
      })
      .from(userAchievements)
      .innerJoin(
        achievementStats,
        and(
          eq(achievementStats.appid, userAchievements.appid),
          eq(achievementStats.achievementApiName, userAchievements.achievementApiName),
        ),
      )
      .where(
        and(
          eq(userAchievements.userId, user.id),
          eq(userAchievements.unlocked, 1),
          isNotNull(achievementStats.finalDifficulty),
        ),
      )
      .groupBy(sql`1`);

    const tiers: Record<string, number> = {};
    for (const band of tierBands()) tiers[band.tier] = 0;
    for (const row of tierRows) tiers[row.tier] = Number(row.n);

    // Marquee achievements the user has actually unlocked: the rarest by Steam
    // global %, and the hardest by our own corpus-anchored ranking.
    const marqueeBase = (extra: SQL) =>
      deps.db
        .select({
          appid: userAchievements.appid,
          apiName: userAchievements.achievementApiName,
          gameName: games.name,
          displayName: achievementStats.displayName,
          icon: achievementStats.icon,
          globalPct: achievementStats.globalPct,
          finalDifficulty: achievementStats.finalDifficulty,
          unlockedAt: userAchievements.unlockedAt,
        })
        .from(userAchievements)
        .innerJoin(
          achievementStats,
          and(
            eq(achievementStats.appid, userAchievements.appid),
            eq(achievementStats.achievementApiName, userAchievements.achievementApiName),
          ),
        )
        .leftJoin(games, eq(games.appid, userAchievements.appid))
        .where(
          and(
            eq(userAchievements.userId, user.id),
            eq(userAchievements.unlocked, 1),
            extra,
          ),
        );

    const [rarest] = await marqueeBase(sql`${achievementStats.globalPct} is not null`)
      .orderBy(achievementStats.globalPct)
      .limit(1);

    const [hardest] = await marqueeBase(sql`${achievementStats.finalDifficulty} is not null`)
      .orderBy(desc(achievementStats.finalDifficulty))
      .limit(1);

    const toMarquee = (row: typeof rarest) =>
      row
        ? {
            appid: row.appid,
            gameName: row.gameName ?? `App ${row.appid}`,
            displayName: row.displayName,
            icon: row.icon,
            globalPct: row.globalPct,
            difficulty: row.finalDifficulty,
            tier:
              row.finalDifficulty == null
                ? null
                : tierForScore(row.finalDifficulty),
            unlockedAt: row.unlockedAt,
          }
        : null;

    const unlocked = Number(libraryRow?.unlocked ?? 0);
    const totalAchievements = Number(libraryRow?.totalAchievements ?? 0);
    const playtimeMinutes = Number(libraryRow?.playtimeMinutes ?? 0);

    reply.send({
      games: Number(libraryRow?.games ?? 0),
      completedGames: Number(completedRow?.n ?? 0),
      playtimeMinutes,
      unlocked,
      totalAchievements,
      completionPct:
        totalAchievements > 0 ? Math.round((unlocked / totalAchievements) * 100) : null,
      tiers,
      rarestUnlock: toMarquee(rarest),
      hardestUnlock: toMarquee(hardest),
    });
  });
}
