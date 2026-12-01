import { createHmac, timingSafeEqual } from 'node:crypto';
import type { FastifyReply, FastifyRequest } from 'fastify';

export const SESSION_COOKIE = 'cm_session';

/** Signed cookie contents. The session row in the database is the source of truth. */
export interface SessionToken {
  id: string;
  exp: number;
}

export interface SessionManager {
  issue(reply: FastifyReply, sessionId: string, expiresAt: number): void;
  read(request: FastifyRequest): SessionToken | null;
  clear(reply: FastifyReply): void;
}

function sign(payload: string, secret: string): string {
  return createHmac('sha256', secret).update(payload).digest('base64url');
}

export function createSessionManager(
  secret: string,
  secure: boolean,
): SessionManager {
  const cookieOptions = {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure,
    path: '/',
  };

  return {
    issue(reply, sessionId, expiresAt) {
      const token: SessionToken = { id: sessionId, exp: expiresAt };
      const payload = Buffer.from(JSON.stringify(token)).toString('base64url');
      reply.setCookie(SESSION_COOKIE, `${payload}.${sign(payload, secret)}`, {
        ...cookieOptions,
        maxAge: Math.max(0, Math.floor((expiresAt - Date.now()) / 1000)),
      });
    },

    read(request) {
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
        const token = JSON.parse(
          Buffer.from(payload, 'base64url').toString('utf8'),
        ) as SessionToken;
        if (typeof token.id !== 'string' || token.exp < Date.now()) return null;
        return token;
      } catch {
        return null;
      }
    },

    clear(reply) {
      reply.clearCookie(SESSION_COOKIE, cookieOptions);
    },
  };
}
