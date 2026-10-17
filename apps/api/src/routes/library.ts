import type { FastifyInstance } from 'fastify';
import { and, desc, eq, gt, isNull, or } from 'drizzle-orm';
import { config, games, userGameProgress } from '@cheevomax/shared';
import { syncLibrary } from '../sync';
import { requireUser } from './me';
import type { Deps } from '../deps';

function legacyHeaderUrl(appid: number): string {
  return `https://cdn.cloudflare.steamstatic.com/steam/apps/${appid}/header.jpg`;
}

function headerUrl(appid: number, stored: string | null): string {
  return stored && stored.length > 0 ? stored : legacyHeaderUrl(appid);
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

  app.post('/api/library/sync', async (request, reply) => {
    const user = await requireUser(deps, request, reply);
    if (!user) return;

    const result = await syncLibrary(
      deps.db,
      deps.steam,
      user.id,
      user.steamId,
      config.LIBRARY_SYNC_LIMIT,
    );

    reply.send(result);
  });
}
