import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import { config } from '@cheevomax/shared';
import { buildDeps } from './deps';
import { registerAuthRoutes } from './routes/auth';
import { registerMeRoutes } from './routes/me';
import { registerLibraryRoutes } from './routes/library';
import { registerGamesRoutes } from './routes/games';
import { registerAllAchievementsRoutes } from './routes/achievements';

async function main(): Promise<void> {
  if (!config.STEAM_API_KEY) {
    console.warn(
      '[api] STEAM_API_KEY is not set — login works, but profile and library fetches will fail.',
    );
  }

  const deps = buildDeps();
  const app = Fastify({ logger: true });

  await app.register(cookie);

  app.get('/health', async () => ({ ok: true }));

  registerAuthRoutes(app, deps);
  registerMeRoutes(app, deps);
  registerLibraryRoutes(app, deps);
  registerGamesRoutes(app, deps);
  registerAllAchievementsRoutes(app, deps);

  await app.listen({ port: config.PORT, host: '0.0.0.0' });
}

main().catch((error) => {
  console.error('[api] fatal:', error);
  process.exit(1);
});
