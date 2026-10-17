import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { User } from '@cheevomax/shared';
import { getUserBySteamId } from '../repo';
import type { Deps } from '../deps';

export async function requireUser(
  deps: Deps,
  request: FastifyRequest,
  reply: FastifyReply,
): Promise<User | null> {
  const session = deps.session.get(request);
  if (!session) {
    reply.code(401).send({ error: 'unauthenticated' });
    return null;
  }

  const user = await getUserBySteamId(deps.db, session.steamId);
  if (!user) {
    reply.code(401).send({ error: 'unauthenticated' });
    return null;
  }

  return user;
}

export function registerMeRoutes(app: FastifyInstance, deps: Deps): void {
  app.get('/api/me', async (request, reply) => {
    const user = await requireUser(deps, request, reply);
    if (!user) return;

    reply.send({
      steamId: user.steamId,
      username: user.username,
      avatarUrl: user.avatarUrl,
    });
  });
}
