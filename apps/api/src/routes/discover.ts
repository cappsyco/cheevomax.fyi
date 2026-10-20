import type { FastifyInstance } from 'fastify';
import { config, discoverFor, refreshDiscover } from '@cheevomax/shared';
import { requireUser } from './me';
import type { Deps } from '../deps';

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

    const query = request.query as { refresh?: string; limit?: string };
    const limitRaw = Number(query.limit);
    const limit = Number.isInteger(limitRaw) && limitRaw > 0 ? Math.min(limitRaw, 200) : 60;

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
}
