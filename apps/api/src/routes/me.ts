import type { User } from '@cheevomax/shared';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { Deps } from '../deps';
import { getSessionUser } from '../repo';

export async function requireUser(
  deps: Deps,
  request: FastifyRequest,
  reply: FastifyReply,
): Promise<User | null> {
  const token = deps.session.read(request);
  if (!token) {
    reply.code(401).send({ error: 'unauthenticated' });
    return null;
  }

  const user = await getSessionUser(deps.db, token.id);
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
