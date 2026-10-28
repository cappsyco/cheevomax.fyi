import type { FastifyInstance } from 'fastify';
import { config, discoverFor, refreshDiscover } from '@cheevomax/shared';
import { requireUser } from './me';
import type { Deps } from '../deps';
import { and, eq } from 'drizzle-orm';
import { discoverBlacklist, discoverProfileBlacklist } from '@cheevomax/shared';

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

export function registerDiscoverRoutes(app: FastifyInstance, deps: Deps): void {
  app.get('/api/discover', async (request, reply) => {
    const user = await requireUser(deps, request, reply);
    if (!user) return;

    const query = request.query as { refresh?: string; limit?: string; force?: string };
    const limitRaw = Number(query.limit);
    const limit = Number.isInteger(limitRaw) && limitRaw > 0 ? Math.min(limitRaw, 200) : 60;
    const force = query.force === '1' || query.force === 'true';

    let refreshingNow = false;
    if (query.refresh !== '0' && !refreshing.has(user.id)) {
      refreshing.add(user.id);
      refreshingNow = true;
      void refreshDiscover(
        {
          db: deps.db,
          store: deps.store,
          storeTags: deps.storeTags,
          tagBudget: config.DISCOVER_TAG_BUDGET,
          maxCandidates: config.DISCOVER_MAX_CANDIDATES,
        },
        user.id,
        force,
      )
        .catch((error) => {
          request.log.error({ err: error }, 'discover refresh failed');
        })
        .finally(() => {
          refreshing.delete(user.id);
        });
    }

    const games = await discoverFor(deps.db, user.id, limit);

    reply.send({
      count: games.length,
      games,
      refreshing: refreshingNow,
    });
  });

  app.post('/api/discover/blacklist', async (request, reply) => {
    const user = await requireUser(deps, request, reply);
    if (!user) return;
    const body = request.body as { appid?: number };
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
    const body = request.body as { appid?: number };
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
      .where(and(eq(discoverProfileBlacklist.userId, user.id), eq(discoverProfileBlacklist.appid, appid)));
    reply.send({ ok: true });
  });
}
