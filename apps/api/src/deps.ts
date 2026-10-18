import type { Db, SteamClient, StoreClient, CommunityClient } from '@cheevomax/shared';
import {
  config,
  openDb,
  CommunityClient as CommunityClientClass,
  SteamClient as SteamClientClass,
  StoreClient as StoreClientClass,
  TokenBucket,
} from '@cheevomax/shared';
import { createSession, type SessionManager } from './session';

export interface Deps {
  db: Db;
  steam: SteamClient;
  store: StoreClient;
  community: CommunityClient;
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
  const store = new StoreClientClass({
    baseUrl: config.STEAM_STORE_API_BASE,
    timeoutMs: config.REQUEST_TIMEOUT_MS,
    bucket,
  });
  // Community pages are large HTML documents; pace far more conservatively
  // than the JSON API, matching the collector's community backfill rate.
  const community = new CommunityClientClass({
    baseUrl: config.STEAM_COMMUNITY_BASE,
    timeoutMs: config.REQUEST_TIMEOUT_MS,
    bucket: new TokenBucket(5, 0.5, 5),
  });

  const secure = config.WEB_ORIGIN.startsWith('https://');
  const session = createSession(config.SESSION_SECRET, config.SESSION_TTL_MS, secure);

  return { db, steam, store, community, session };
}
