import { createHmac, timingSafeEqual } from 'node:crypto';
import type { FastifyReply, FastifyRequest } from 'fastify';

export const SESSION_COOKIE = 'cm_session';

export interface Session {
  steamId: string;
  exp: number;
}

export interface SessionManager {
  set(reply: FastifyReply, steamId: string): void;
  get(request: FastifyRequest): Session | null;
  clear(reply: FastifyReply): void;
}

function sign(payload: string, secret: string): string {
  return createHmac('sha256', secret).update(payload).digest('base64url');
}

export function createSession(
  secret: string,
  ttlMs: number,
  secure: boolean,
): SessionManager {
  const cookieOptions = {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure,
    path: '/',
  };

  return {
    set(reply, steamId) {
      const session: Session = { steamId, exp: Date.now() + ttlMs };
      const payload = Buffer.from(JSON.stringify(session)).toString('base64url');
      reply.setCookie(SESSION_COOKIE, `${payload}.${sign(payload, secret)}`, {
        ...cookieOptions,
        maxAge: Math.floor(ttlMs / 1000),
      });
    },

    get(request) {
      const raw = request.cookies[SESSION_COOKIE];
      if (!raw) return null;

      const dot = raw.lastIndexOf('.');
      if (dot <= 0) return null;

      const payload = raw.slice(0, dot);
      const provided = raw.slice(dot + 1);
      const expected = sign(payload, secret);
      if (provided.length !== expected.length) return null;
      if (!timingSafeEqual(Buffer.from(provided), Buffer.from(expected))) return null;

      try {
        const session = JSON.parse(
          Buffer.from(payload, 'base64url').toString('utf8'),
        ) as Session;
        if (typeof session.steamId !== 'string' || session.exp < Date.now()) return null;
        return session;
      } catch {
        return null;
      }
    },

    clear(reply) {
      reply.clearCookie(SESSION_COOKIE, cookieOptions);
    },
  };
}
