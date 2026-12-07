import {
  config,
  discoverBlacklist,
  discoverFor,
  discoverProfileBlacklist,
  refreshDiscover,
} from '@cheevomax/shared';
import { and, eq } from 'drizzle-orm';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Deps } from '../deps';
import { createRateLimiter, rejectIfLimited } from '../rate-limit';
import { requireUser } from './me';

/**
 * Discover: unowned games ranked by similarity to the user's completed games.
 *
 * A refresh involves store-page scrapes (tags + "more like this"), which are
 * slow and rate-limited, so it runs in the background: the endpoint returns
 * whatever is cached immediately and kicks off a refresh if none is running.
 * The cache only grows (tags are keyed by appid and kept forever), so the page
 * gets richer across visits instead of ever blocking.
 */

/** Per-user refresh-in-flight guard (single API process; collector also warms). */
const refreshing = new Set<number>();

/** Automatic refreshes run at most once per window per user; a visit inside the window reads the cache. */
const autoRefreshLimiter = createRateLimiter({ windowMs: 15 * 60 * 1000, max: 1 });
/** Forced refreshes re-validate every candidate, so they are rarer still. */
const forceRefreshLimiter = createRateLimiter({ windowMs: 5 * 60 * 1000, max: 1 });

/** Start a background refresh unless one is already running for this user. */
function startRefresh(
  deps: Deps,
  request: FastifyRequest,
  userId: number,
  force: boolean,
): boolean {
  if (refreshing.has(userId)) return false;
  refreshing.add(userId);
  void refreshDiscover(
    {
      db: deps.db,
      store: deps.store,
      storeTags: deps.storeTags,
      tagBudget: config.DISCOVER_TAG_BUDGET,
      maxCandidates: config.DISCOVER_MAX_CANDIDATES,
    },
    userId,
    force,
  )
    .catch((error) => {
      request.log.error({ err: error }, 'discover refresh failed');
    })
    .finally(() => {
      refreshing.delete(userId);
    });
  return true;
}

export function registerDiscoverRoutes(app: FastifyInstance, deps: Deps): void {
  app.get('/api/discover', async (request, reply) => {
    const user = await requireUser(deps, request, reply);
    if (!user) return;

    const query = request.query as { refresh?: string; limit?: string };
    const limitRaw = Number(query.limit);
    const limit = Number.isInteger(limitRaw) && limitRaw > 0 ? Math.min(limitRaw, 200) : 60;

    let refreshingNow = false;
    if (query.refresh !== '0' && autoRefreshLimiter.consume(String(user.id)) === null) {
      refreshingNow = startRefresh(deps, request, user.id, false);
    }

    const games = await discoverFor(deps.db, user.id, limit);

    reply.send({
      count: games.length,
      games,
      refreshing: refreshingNow,
    });
  });

  app.post('/api/discover/refresh', async (request, reply) => {
    const user = await requireUser(deps, request, reply);
    if (!user) return;
    if (rejectIfLimited(forceRefreshLimiter, String(user.id), reply)) return;

    reply.send({ refreshing: startRefresh(deps, request, user.id, true) });
  });

  app.post('/api/discover/blacklist', async (request, reply) => {
    const user = await requireUser(deps, request, reply);
    if (!user) return;
    const body = (request.body ?? {}) as { appid?: number };
    const appid = Number(body.appid);
    if (!Number.isInteger(appid) || appid <= 0) {
      reply.code(400).send({ error: 'bad_request' });
      return;
    }
    const now = Date.now();
    await deps.db
      .insert(discoverBlacklist)
      .values({ userId: user.id, appid, createdAt: now })
      .onDuplicateKeyUpdate({ set: { createdAt: now } });
    reply.send({ ok: true });
  });

  app.delete('/api/discover/blacklist/:appid', async (request, reply) => {
    const user = await requireUser(deps, request, reply);
    if (!user) return;
    const params = request.params as { appid?: string };
    const appid = Number(params.appid);
    if (!Number.isInteger(appid) || appid <= 0) {
      reply.code(400).send({ error: 'bad_request' });
      return;
    }
    await deps.db
      .delete(discoverBlacklist)
      .where(and(eq(discoverBlacklist.userId, user.id), eq(discoverBlacklist.appid, appid)));
    reply.send({ ok: true });
  });

  app.post('/api/discover/profile-blacklist', async (request, reply) => {
    const user = await requireUser(deps, request, reply);
    if (!user) return;
    const body = (request.body ?? {}) as { appid?: number };
    const appid = Number(body.appid);
    if (!Number.isInteger(appid) || appid <= 0) {
      reply.code(400).send({ error: 'bad_request' });
      return;
    }
    const now = Date.now();
    await deps.db
      .insert(discoverProfileBlacklist)
      .values({ userId: user.id, appid, createdAt: now })
      .onDuplicateKeyUpdate({ set: { createdAt: now } });
    reply.send({ ok: true });
  });

  app.delete('/api/discover/profile-blacklist/:appid', async (request, reply) => {
    const user = await requireUser(deps, request, reply);
    if (!user) return;
    const params = request.params as { appid?: string };
    const appid = Number(params.appid);
    if (!Number.isInteger(appid) || appid <= 0) {
      reply.code(400).send({ error: 'bad_request' });
      return;
    }
    await deps.db
      .delete(discoverProfileBlacklist)
      .where(
        and(
          eq(discoverProfileBlacklist.userId, user.id),
          eq(discoverProfileBlacklist.appid, appid),
        ),
      );
    reply.send({ ok: true });
  });
}
