import { existsSync } from 'node:fs';
import { STATUS_CODES } from 'node:http';
import { resolve } from 'node:path';
import { closeDb, config, repoRoot } from '@cheevomax/shared';
import cookie from '@fastify/cookie';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyError } from 'fastify';
import { buildDeps } from './deps';
import { registerAccountRoutes } from './routes/account';
import { registerAllAchievementsRoutes } from './routes/achievements';
import { registerAuthRoutes } from './routes/auth';
import { registerDiscoverRoutes } from './routes/discover';
import { registerGamesRoutes } from './routes/games';
import { registerLibraryRoutes } from './routes/library';
import { registerMeRoutes } from './routes/me';
import { registerProfileRoutes } from './routes/profile';

function parseTrustProxy(raw: string): boolean | string[] {
  if (raw === 'false') return false;
  if (raw === 'true') return true;
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

async function main(): Promise<void> {
  if (!config.STEAM_API_KEY) {
    console.warn(
      '[api] STEAM_API_KEY is not set — login works, but profile and library fetches will fail.',
    );
  }

  const deps = await buildDeps();
  const app = Fastify({ logger: true, trustProxy: parseTrustProxy(config.TRUST_PROXY) });
  app.setErrorHandler((error: FastifyError, request, reply) => {
    const statusCode =
      typeof error.statusCode === 'number' && error.statusCode >= 400 && error.statusCode <= 599
        ? error.statusCode
        : 500;
    if (statusCode >= 500) {
      request.log.error({ err: error, method: request.method, url: request.url }, 'request failed');
    }
    reply.code(statusCode).send({
      statusCode,
      error: STATUS_CODES[statusCode] ?? 'Error',
      message: statusCode >= 500 ? (STATUS_CODES[statusCode] ?? 'Error') : error.message,
    });
  });
  app.addHook('onClose', async () => closeDb(deps.db));
  if (process.env.NODE_ENV === 'production') {
    app.addHook('onRequest', async (request, reply) => {
      if (request.protocol === 'https') return;

      const target = new URL(config.PUBLIC_API_URL);
      const requestedUrl = new URL(request.url, 'http://localhost');
      target.pathname = requestedUrl.pathname;
      target.search = requestedUrl.search;
      return reply.redirect(target.toString(), 301);
    });
  }

  await app.register(cookie);

  const webDist = resolve(repoRoot(), 'apps/web/dist');
  if (existsSync(webDist)) {
    await app.register(fastifyStatic, { root: webDist });
    app.get('/', async (_request, reply) => reply.sendFile('index.html'));
    app.get('/achievements', async (_request, reply) => reply.sendFile('index.html'));
    app.get('/discover', async (_request, reply) => reply.sendFile('index.html'));
    app.get('/profile', async (_request, reply) => reply.sendFile('index.html'));
  } else if (process.env.NODE_ENV === 'production') {
    throw new Error(`Production web build not found at ${webDist}`);
  }

  app.get('/health', async () => ({ ok: true }));

  registerAuthRoutes(app, deps);
  registerMeRoutes(app, deps);
  registerLibraryRoutes(app, deps);
  registerGamesRoutes(app, deps);
  registerAllAchievementsRoutes(app, deps);
  registerDiscoverRoutes(app, deps);
  registerProfileRoutes(app, deps);
  registerAccountRoutes(app, deps);

  await app.listen({ port: config.PORT, host: '0.0.0.0' });
}

main().catch((error) => {
  console.error('[api] fatal:', error);
  process.exit(1);
});
