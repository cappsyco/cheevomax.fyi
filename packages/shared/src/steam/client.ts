import { TokenBucket } from '../http/token-bucket';

export interface SteamClientOptions {
  steamApiKey?: string | undefined;
  baseUrl: string;
  timeoutMs: number;
  bucket: TokenBucket;
  fetchImpl?: typeof fetch;
  maxRetries?: number;
}

export interface GlobalAchievementPercentage {
  apiName: string;
  percent: number;
}

export interface SteamPlayerSummary {
  steamId: string;
  personaName: string;
  profileUrl: string;
  avatar: string | null;
  visibility: number | null;
}

export interface SteamOwnedGame {
  appid: number;
  name: string | null;
  playtimeForever: number;
  playtimeTwoWeeks: number;
  iconUrl: string | null;
}

export interface SteamPlayerAchievement {
  apiName: string;
  achieved: boolean;
  unlockTime: number | null;
}

export interface SteamAchievementSchema {
  apiName: string;
  displayName: string;
  description: string | null;
  hidden: boolean;
  icon: string | null;
  icongray: string | null;
}

export class SteamApiKeyRequiredError extends Error {
  constructor() {
    super('This Steam endpoint requires STEAM_API_KEY to be set');
    this.name = 'SteamApiKeyRequiredError';
  }
}

/** Steam URLs carry the API key in the query string; never let it reach an error message or log. */
function redactUrl(url: URL): string {
  const safe = new URL(url.toString());
  if (safe.searchParams.has('key')) safe.searchParams.set('key', 'REDACTED');
  return safe.toString();
}

export class SteamHttpError extends Error {
  constructor(
    public readonly status: number,
    public readonly url: string,
    message?: string,
  ) {
    super(message ?? `Steam API responded ${status} for ${url}`);
    this.name = 'SteamHttpError';
  }
}

interface GlobalPercentagesPayload {
  achievementpercentages?: {
    achievements?: Array<{ name?: string; percent?: number | string }>;
  };
}

interface PlayerSummariesPayload {
  response?: {
    players?: Array<{
      steamid?: string;
      personaname?: string;
      profileurl?: string;
      avatarfull?: string;
      communityvisibilitystate?: number;
    }>;
  };
}

interface OwnedGamesPayload {
  response?: {
    games?: Array<{
      appid?: number;
      name?: string;
      playtime_forever?: number;
      playtime_2weeks?: number;
      img_icon_url?: string;
    }>;
  };
}

interface PlayerAchievementsPayload {
  playerstats?: {
    success?: boolean;
    achievements?: Array<{
      apiname?: string;
      achieved?: number;
      unlocktime?: number;
    }>;
  };
}

interface SchemaForGamePayload {
  game?: {
    gameName?: string;
    gameVersion?: string;
    availableGameStats?: {
      achievements?: Array<{
        name?: string;
        displayName?: string;
        description?: string;
        hidden?: number;
        icon?: string;
        icongray?: string;
      }>;
    };
  };
}

export class SteamClient {
  private readonly fetchImpl: typeof fetch;
  private readonly maxRetries: number;

  constructor(private readonly options: SteamClientOptions) {
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.maxRetries = options.maxRetries ?? 3;
  }

  /**
   * GetGlobalAchievementPercentagesForApp — no API key required.
   * Percentages are returned at the highest precision Steam exposes;
   * store them verbatim (float64 REAL) for S7 reconstruction.
   */
  async getGlobalAchievementPercentages(
    appid: number,
  ): Promise<GlobalAchievementPercentage[]> {
    const url = new URL(
      `${this.options.baseUrl}/ISteamUserStats/GetGlobalAchievementPercentagesForApp/v2/`,
    );
    url.searchParams.set('gameid', String(appid));

    const payload = await this.requestJson<GlobalPercentagesPayload>(url);
    const achievements = payload.achievementpercentages?.achievements ?? [];

    return achievements
      .filter((a): a is { name: string; percent?: number | string } =>
        typeof a.name === 'string',
      )
      .map((a) => ({ apiName: a.name, percent: Number(a.percent) }))
      .filter((a) => Number.isFinite(a.percent));
  }

  /**
   * GetPlayerSummaries (v2) — public profile data. Requires an API key.
   * Returns whatever Steam exposes; private profiles omit most fields.
   */
  async getPlayerSummaries(steamIds: string[]): Promise<SteamPlayerSummary[]> {
    const url = this.keyedUrl('/ISteamUser/GetPlayerSummaries/v2/');
    url.searchParams.set('steamids', steamIds.join(','));

    const payload = await this.requestJson<PlayerSummariesPayload>(url);
    const players = payload.response?.players ?? [];

    return players
      .filter((p): p is { steamid: string } & typeof p => typeof p.steamid === 'string')
      .map((p) => ({
        steamId: p.steamid,
        personaName: p.personaname ?? '',
        profileUrl: p.profileurl ?? `https://steamcommunity.com/profiles/${p.steamid}`,
        avatar: p.avatarfull ?? null,
        visibility: p.communityvisibilitystate ?? null,
      }));
  }

  /**
   * GetOwnedGames (v1) — the user's library with playtime. Requires an API key.
   * Returns an empty list when the profile's game details are private.
   */
  async getOwnedGames(steamId: string): Promise<SteamOwnedGame[]> {
    const url = this.keyedUrl('/IPlayerService/GetOwnedGames/v1/');
    url.searchParams.set('steamid', steamId);
    url.searchParams.set('include_appinfo', '1');
    url.searchParams.set('include_played_free_games', '1');

    const payload = await this.requestJson<OwnedGamesPayload>(url);
    const games = payload.response?.games ?? [];

    return games
      .filter((g): g is { appid: number } & typeof g => typeof g.appid === 'number')
      .map((g) => ({
        appid: g.appid,
        name: g.name ?? null,
        playtimeForever: g.playtime_forever ?? 0,
        playtimeTwoWeeks: g.playtime_2weeks ?? 0,
        iconUrl: g.img_icon_url
          ? `https://media.steampowered.com/steamcommunity/public/images/apps/${g.appid}/${g.img_icon_url}.jpg`
          : null,
      }));
  }

  /**
   * GetPlayerAchievements (v1) — per-achievement unlock state for a user.
   * Requires an API key. Throws SteamHttpError(400) for games with no stats.
   */
  async getPlayerAchievements(
    steamId: string,
    appid: number,
  ): Promise<SteamPlayerAchievement[]> {
    const url = this.keyedUrl('/ISteamUserStats/GetPlayerAchievements/v1/');
    url.searchParams.set('steamid', steamId);
    url.searchParams.set('appid', String(appid));

    const payload = await this.requestJson<PlayerAchievementsPayload>(url);
    if (payload.playerstats?.success === false) {
      const endpoint = `${this.options.baseUrl}/ISteamUserStats/GetPlayerAchievements/v1/`;
      throw new SteamHttpError(400, endpoint, 'Steam could not return player achievements');
    }
    const achievements = payload.playerstats?.achievements ?? [];

    return achievements
      .filter((a): a is { apiname: string } & typeof a => typeof a.apiname === 'string')
      .map((a) => ({
        apiName: a.apiname,
        achieved: a.achieved === 1,
        unlockTime: a.unlocktime ? a.unlocktime : null,
      }));
  }

  /**
   * GetSchemaForGame (v2) — achievement display names, descriptions, icons and
   * hidden flags. Requires an API key. `description` is omitted by Steam for
   * hidden achievements (D11); callers must handle null and fall back to a
   * name-only classification.
   */
  async getSchemaForGame(appid: number): Promise<SteamAchievementSchema[]> {
    const url = this.keyedUrl('/ISteamUserStats/GetSchemaForGame/v2/');
    url.searchParams.set('appid', String(appid));

    const payload = await this.requestJson<SchemaForGamePayload>(url);
    const achievements = payload.game?.availableGameStats?.achievements ?? [];

    return achievements
      .filter((a): a is { name: string } & typeof a => typeof a.name === 'string')
      .map((a) => ({
        apiName: a.name,
        displayName: a.displayName ?? a.name,
        description: typeof a.description === 'string' ? a.description : null,
        hidden: a.hidden === 1,
        icon: a.icon ?? null,
        icongray: a.icongray ?? null,
      }));
  }

  private keyedUrl(path: string): URL {
    if (!this.options.steamApiKey) throw new SteamApiKeyRequiredError();
    const url = new URL(`${this.options.baseUrl}${path}`);
    url.searchParams.set('key', this.options.steamApiKey);
    url.searchParams.set('format', 'json');
    return url;
  }

  private async requestJson<T>(url: URL, attempt = 0): Promise<T> {
    await this.options.bucket.take();

    const controller = new AbortController();
    const timeout = setTimeout(
      () => controller.abort(),
      this.options.timeoutMs,
    );

    let response: Response;
    try {
      response = await this.fetchImpl(url, { signal: controller.signal });
    } catch (error) {
      clearTimeout(timeout);
      if (attempt < this.maxRetries) {
        await this.backoff(attempt);
        return this.requestJson<T>(url, attempt + 1);
      }
      throw error;
    } finally {
      clearTimeout(timeout);
    }

    if (response.status === 429 || response.status >= 500) {
      if (attempt < this.maxRetries) {
        await this.backoff(attempt);
        return this.requestJson<T>(url, attempt + 1);
      }
      throw new SteamHttpError(response.status, redactUrl(url));
    }

    if (!response.ok) {
      throw new SteamHttpError(response.status, redactUrl(url));
    }

    return (await response.json()) as T;
  }

  private async backoff(attempt: number): Promise<void> {
    const base = 1000 * 2 ** attempt;
    const jitter = Math.random() * 500;
    await new Promise((r) => setTimeout(r, base + jitter));
  }
}
