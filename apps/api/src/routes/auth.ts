import { randomBytes } from 'node:crypto';
import { config } from '@cheevomax/shared';
import type { FastifyInstance } from 'fastify';
import type { Deps } from '../deps';
import { createSession, ensureUser, revokeSession } from '../repo';
import { buildLoginUrl, verifyAssertion } from '../steam-openid';

/**
 * Binds the OpenID round trip to the browser that started it. Without this, an
 * attacker can start a login with their own Steam account and get a victim's
 * browser to complete it, signing the victim into the attacker's account.
 */
const LOGIN_STATE_COOKIE = 'cm_login_state';
const LOGIN_STATE_PATH = '/auth';
const LOGIN_STATE_TTL_SECONDS = 10 * 60;

export function registerAuthRoutes(app: FastifyInstance, deps: Deps): void {
  const secure = config.WEB_ORIGIN.startsWith('https://');
  const stateCookieOptions = {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure,
    path: LOGIN_STATE_PATH,
  };
  const returnToFor = (state: string) =>
    `${config.PUBLIC_API_URL}/auth/steam/return?state=${state}`;

  app.get('/auth/steam', async (_request, reply) => {
    const state = randomBytes(24).toString('base64url');
    reply.setCookie(LOGIN_STATE_COOKIE, state, {
      ...stateCookieOptions,
      maxAge: LOGIN_STATE_TTL_SECONDS,
    });
    reply.redirect(buildLoginUrl(config.PUBLIC_API_URL, returnToFor(state)));
  });

  app.get('/auth/steam/return', async (request, reply) => {
    const expectedState = request.cookies[LOGIN_STATE_COOKIE];
    reply.clearCookie(LOGIN_STATE_COOKIE, stateCookieOptions);
    const query = request.query as Record<string, unknown>;
    if (!expectedState || query.state !== expectedState) {
      reply.code(401).send({ error: 'openid_state_mismatch' });
      return;
    }

    const steamId = await verifyAssertion(query, returnToFor(expectedState));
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

    const user = await ensureUser(deps.db, steamId, { personaName, avatar });
    const session = await createSession(deps.db, user.id, config.SESSION_TTL_MS);
    deps.session.issue(reply, session.id, session.expiresAt);
    reply.redirect(config.WEB_ORIGIN);
  });

  app.post('/auth/logout', async (request, reply) => {
    const token = deps.session.read(request);
    if (token) await revokeSession(deps.db, token.id);
    deps.session.clear(reply);
    reply.send({ ok: true });
  });
}
