import type { FastifyInstance } from 'fastify';
import { and, eq } from 'drizzle-orm';
import {
  achievementStats,
  games,
  isQuickWin,
  tierForScore,
  userAchievements,
} from '@cheevomax/shared';
import { requireUser } from './me';
import type { Deps } from '../deps';

function legacyHeaderUrl(appid: number): string {
  return `https://cdn.cloudflare.steamstatic.com/steam/apps/${appid}/header.jpg`;
}

function headerUrl(appid: number, stored: string | null): string {
  return stored && stored.length > 0 ? stored : legacyHeaderUrl(appid);
}

function parseFlags(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as string[]) : [];
  } catch {
    return [];
  }
}

export function registerGamesRoutes(app: FastifyInstance, deps: Deps): void {
  app.get<{ Params: { appid: string } }>(
    '/api/games/:appid/achievements',
    async (request, reply) => {
      const user = await requireUser(deps, request, reply);
      if (!user) return;

      const appid = Number(request.params.appid);
      if (!Number.isInteger(appid) || appid <= 0) {
        reply.code(400).send({ error: 'invalid appid' });
        return;
      }

      const gameRows = await deps.db
        .select({
          appid: games.appid,
          name: games.name,
          headerImage: games.headerImage,
        })
        .from(games)
        .where(eq(games.appid, appid))
        .limit(1);
      const game = gameRows[0];

      const rows = await deps.db
        .select({
          apiName: achievementStats.achievementApiName,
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
          unlocked: userAchievements.unlocked,
          unlockedAt: userAchievements.unlockedAt,
        })
        .from(achievementStats)
        .leftJoin(
          userAchievements,
          and(
            eq(userAchievements.appid, achievementStats.appid),
            eq(userAchievements.achievementApiName, achievementStats.achievementApiName),
            eq(userAchievements.userId, user.id),
          ),
        )
        .where(eq(achievementStats.appid, appid));

      const achievements = rows.map((r) => ({
        apiName: r.apiName,
        displayName: r.displayName,
        description: r.description,
        hidden: r.hidden === 1,
        icon: r.unlocked === 1 ? r.icon : r.icongray ?? r.icon,
        globalPct: r.globalPct,
        tier: r.finalDifficulty == null ? null : tierForScore(r.finalDifficulty),
        finalDifficulty: r.finalDifficulty,
        calibratedDifficulty: (r as any).calibratedDifficulty ?? null,
        priorDifficulty: (r as any).priorDifficulty ?? null,
        confidence: r.confidence,
        nlpPrior: r.nlpPrior,
        nlpFlags: parseFlags(r.nlpFlags),
        unlocked: r.unlocked === 1,
        unlockedAt: r.unlockedAt,
        quickWin: isQuickWin({
          finalDifficulty: r.finalDifficulty,
          nlpPrior: r.nlpPrior,
          conditionalRarity: r.conditionalRarity,
          unobtainable: r.unobtainable === 1,
        }),
      }));
      const knownApiNames = new Set(achievements.map((a) => a.apiName));
      const userOnlyRows = await deps.db
        .select({
          apiName: userAchievements.achievementApiName,
          unlocked: userAchievements.unlocked,
          unlockedAt: userAchievements.unlockedAt,
        })
        .from(userAchievements)
        .where(
          and(
            eq(userAchievements.userId, user.id),
            eq(userAchievements.appid, appid),
          ),
        );

      for (const row of userOnlyRows) {
        if (knownApiNames.has(row.apiName)) continue;
        achievements.push({
          apiName: row.apiName,
          displayName: null,
          description: null,
          hidden: false,
          icon: null,
          globalPct: null,
          tier: null,
          finalDifficulty: null,
          calibratedDifficulty: null,
          priorDifficulty: null,
          confidence: null,
          nlpPrior: null,
          nlpFlags: [],
          unlocked: row.unlocked === 1,
          unlockedAt: row.unlockedAt,
          quickWin: false,
        });
      }

      const summary = { bronze: 0, silver: 0, gold: 0, diamond: 0, quickWins: 0, unlocked: 0 };
      for (const a of achievements) {
        if (a.tier) summary[a.tier.toLowerCase() as 'bronze' | 'silver' | 'gold' | 'diamond'] += 1;
        if (a.unlocked) summary.unlocked += 1;
        else if (a.quickWin) summary.quickWins += 1;
      }

      reply.send({
        appid,
        name: game?.name ?? `App ${appid}`,
        headerUrl: headerUrl(appid, game?.headerImage ?? null),
        count: achievements.length,
        summary,
        achievements,
      });
    },
  );
}
