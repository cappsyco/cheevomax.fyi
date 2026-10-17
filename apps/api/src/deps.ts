import type { Db, SteamClient } from '@cheevomax/shared';
import { config, openDb, SteamClient as SteamClientClass, TokenBucket } from '@cheevomax/shared';
import { createSession, type SessionManager } from './session';

export interface Deps {
  db: Db;
  steam: SteamClient;
  session: SessionManager;
}

export async function buildDeps(): Promise<Deps> {
  if (!config.SESSION_SECRET) {
    throw new Error('SESSION_SECRET must be set (>=16 chars) to run the API');
  }

  const db = await openDb();
  const bucket = new TokenBucket(60, 30, 5);
  const steam = new SteamClientClass({
    steamApiKey: config.STEAM_API_KEY,
    baseUrl: config.STEAM_API_BASE,
    timeoutMs: config.REQUEST_TIMEOUT_MS,
    bucket,
  });

  const secure = config.WEB_ORIGIN.startsWith('https://');
  const session = createSession(config.SESSION_SECRET, config.SESSION_TTL_MS, secure);

  return { db, steam, session };
}
