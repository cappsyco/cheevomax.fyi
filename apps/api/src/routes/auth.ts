import type { FastifyInstance } from 'fastify';
import { config } from '@cheevomax/shared';
import { buildLoginUrl, verifyAssertion } from '../steam-openid';
import { ensureUser } from '../repo';
import type { Deps } from '../deps';

export function registerAuthRoutes(app: FastifyInstance, deps: Deps): void {
  const returnTo = `${config.PUBLIC_API_URL}/auth/steam/return`;

  app.get('/auth/steam', async (_request, reply) => {
    reply.redirect(buildLoginUrl(config.PUBLIC_API_URL, returnTo));
  });

  app.get('/auth/steam/return', async (request, reply) => {
    const steamId = await verifyAssertion(request.query as Record<string, unknown>);
    if (!steamId) {
      reply.code(401).send({ error: 'openid_verification_failed' });
      return;
    }

    let personaName: string | null = null;
    let avatar: string | null = null;
    try {
      const [profile] = await deps.steam.getPlayerSummaries([steamId]);
      if (profile) {
        personaName = profile.personaName;
        avatar = profile.avatar;
      }
    } catch {
      // Profile fetch is best-effort; login still succeeds.
    }

    await ensureUser(deps.db, steamId, { personaName, avatar });
    deps.session.set(reply, steamId);
    reply.redirect(config.WEB_ORIGIN);
  });

  app.post('/auth/logout', async (_request, reply) => {
    deps.session.clear(reply);
    reply.send({ ok: true });
  });
}
