import type { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import {
  discoverBlacklist,
  discoverProfileBlacklist,
  games,
  librarySyncJobs,
  playtimeSnapshots,
  sessions,
  userAchievements,
  userGameProgress,
  users,
} from '@cheevomax/shared';
import { requireUser } from './me';
import type { Deps } from '../deps';
import { createRateLimiter, rejectIfLimited } from '../rate-limit';

const HOUR_MS = 60 * 60 * 1000;
const exportLimiter = createRateLimiter({ windowMs: HOUR_MS, max: 5 });
const deleteLimiter = createRateLimiter({ windowMs: HOUR_MS, max: 3 });

/**
 * GDPR-style data access: everything Cheevomax stores about the signed-in user,
 * as a single JSON download. Games and achievement stats are shared corpus data,
 * so for each owned app we include only the name and the user's own progress.
 */
export function registerAccountRoutes(app: FastifyInstance, deps: Deps): void {
  app.get('/api/account/export', async (request, reply) => {
    const user = await requireUser(deps, request, reply);
    if (!user) return;
    if (rejectIfLimited(exportLimiter, String(user.id), reply)) return;

    const [progress, achievements, playtime, blacklist, profileBlacklist, syncJobs] =
      await Promise.all([
        deps.db
          .select({
            appid: userGameProgress.appid,
            name: games.name,
            unlockedCount: userGameProgress.unlockedCount,
            totalCount: userGameProgress.totalCount,
            playtimeMinutes: userGameProgress.playtimeMinutes,
            lastSynced: userGameProgress.lastSynced,
          })
          .from(userGameProgress)
          .leftJoin(games, eq(games.appid, userGameProgress.appid))
          .where(eq(userGameProgress.userId, user.id)),
        deps.db
          .select({
            appid: userAchievements.appid,
            achievementApiName: userAchievements.achievementApiName,
            unlocked: userAchievements.unlocked,
            unlockedAt: userAchievements.unlockedAt,
          })
          .from(userAchievements)
          .where(eq(userAchievements.userId, user.id)),
        deps.db
          .select()
          .from(playtimeSnapshots)
          .where(eq(playtimeSnapshots.userId, user.id)),
        deps.db.select().from(discoverBlacklist).where(eq(discoverBlacklist.userId, user.id)),
        deps.db
          .select()
          .from(discoverProfileBlacklist)
          .where(eq(discoverProfileBlacklist.userId, user.id)),
        deps.db.select().from(librarySyncJobs).where(eq(librarySyncJobs.userId, user.id)),
      ]);

    const payload = {
      exportedAt: new Date().toISOString(),
      account: {
        steamId: user.steamId,
        username: user.username,
        avatarUrl: user.avatarUrl,
        createdAt: user.createdAt,
      },
      library: progress,
      achievements,
      playtime,
      discover: {
        hiddenGames: blacklist.map((row) => ({ appid: row.appid, createdAt: row.createdAt })),
        ignoredForMatching: profileBlacklist.map((row) => ({
          appid: row.appid,
          createdAt: row.createdAt,
        })),
      },
      syncJobs: syncJobs.map((job) => ({
        jobId: job.jobId,
        owned: job.owned,
        total: job.total,
        processed: job.processed,
        complete: job.complete === 1,
        updatedAt: job.updatedAt,
      })),
    };

    reply
      .header('Content-Type', 'application/json; charset=utf-8')
      .header(
        'Content-Disposition',
        `attachment; filename="cheevomax-export-${user.steamId}.json"`,
      )
      .send(JSON.stringify(payload, null, 2));
  });

  app.delete('/api/account', async (request, reply) => {
    const user = await requireUser(deps, request, reply);
    if (!user) return;
    if (rejectIfLimited(deleteLimiter, String(user.id), reply)) return;

    await deps.db.transaction(async (tx) => {
      await tx.delete(sessions).where(eq(sessions.userId, user.id));
      await tx.delete(librarySyncJobs).where(eq(librarySyncJobs.userId, user.id));
      await tx.delete(playtimeSnapshots).where(eq(playtimeSnapshots.userId, user.id));
      await tx.delete(userAchievements).where(eq(userAchievements.userId, user.id));
      await tx.delete(userGameProgress).where(eq(userGameProgress.userId, user.id));
      await tx.delete(discoverBlacklist).where(eq(discoverBlacklist.userId, user.id));
      await tx
        .delete(discoverProfileBlacklist)
        .where(eq(discoverProfileBlacklist.userId, user.id));
      await tx.delete(users).where(eq(users.id, user.id));
    });

    deps.session.clear(reply);
    reply.send({ ok: true });
  });
}
