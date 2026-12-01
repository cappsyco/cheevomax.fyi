import type { FastifyInstance } from 'fastify';
import { and, desc, eq } from 'drizzle-orm';
import {
  achievementStats,
  games,
  isQuickWin,
  tierForScore,
  userAchievements,
} from '@cheevomax/shared';
import { requireUser } from './me';
import type { Deps } from '../deps';
import { headerUrl, parseFlags } from '../format';

export function registerAllAchievementsRoutes(app: FastifyInstance, deps: Deps): void {
  app.get('/api/achievements/all', async (request, reply) => {
    const user = await requireUser(deps, request, reply);
    if (!user) return;

    const rows = await deps.db
      .select({
        appid: userAchievements.appid,
        apiName: userAchievements.achievementApiName,
        unlocked: userAchievements.unlocked,
        unlockedAt: userAchievements.unlockedAt,
        name: games.name,
        headerImage: games.headerImage,
        displayName: achievementStats.displayName,
        description: achievementStats.description,
        hidden: achievementStats.hidden,
        icon: achievementStats.icon,
        icongray: achievementStats.icongray,
        globalPct: achievementStats.globalPct,
        conditionalRarity: achievementStats.conditionalRarity,
        finalDifficulty: achievementStats.finalDifficulty,
        calibratedDifficulty: achievementStats.calibratedDifficulty,
        priorDifficulty: achievementStats.priorDifficulty,
        confidence: achievementStats.confidence,
        nlpPrior: achievementStats.nlpDifficultyPrior,
        nlpFlags: achievementStats.nlpFlags,
        unobtainable: achievementStats.unobtainableFlag,
      })
      .from(userAchievements)
      .leftJoin(games, eq(games.appid, userAchievements.appid))
      .leftJoin(
        achievementStats,
        and(
          eq(achievementStats.appid, userAchievements.appid),
          eq(achievementStats.achievementApiName, userAchievements.achievementApiName),
        ),
      )
      .where(eq(userAchievements.userId, user.id))
      .orderBy(desc(achievementStats.finalDifficulty));

    const achievements = rows
      .filter((r) => r.unlocked === 1 && r.finalDifficulty != null)
      .map((r) => ({
        appid: r.appid,
        gameName: r.name ?? `App ${r.appid}`,
        headerUrl: headerUrl(r.appid, r.headerImage ?? null),
        apiName: r.apiName,
        displayName: r.displayName,
        description: r.description,
        hidden: r.hidden === 1,
        icon: r.icon ?? r.icongray ?? null,
        globalPct: r.globalPct,
        tier: r.finalDifficulty == null ? null : tierForScore(r.finalDifficulty),
        finalDifficulty: r.finalDifficulty,
        calibratedDifficulty: r.calibratedDifficulty,
        priorDifficulty: r.priorDifficulty,
        confidence: r.confidence,
        nlpPrior: r.nlpPrior,
        nlpFlags: parseFlags(r.nlpFlags),
        unlockedAt: r.unlockedAt,
        quickWin: isQuickWin({
          finalDifficulty: r.finalDifficulty,
          nlpPrior: r.nlpPrior,
          conditionalRarity: r.conditionalRarity,
          unobtainable: r.unobtainable === 1,
        }),
      }));

    reply.send({ count: achievements.length, achievements });
  });
}
