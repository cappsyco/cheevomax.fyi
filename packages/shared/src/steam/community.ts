import type { TokenBucket } from '../http/token-bucket';
import { SteamHttpError } from './client';

export interface CommunityAchievement {
  apiName: string;
  name: string | null;
  description: string | null;
  hidden: boolean;
  archived: boolean;
  icon: string | null;
  iconGray: string | null;
}

export interface CommunityClientOptions {
  baseUrl: string;
  timeoutMs: number;
  bucket: TokenBucket;
  userAgent?: string;
  fetchImpl?: typeof fetch;
  maxRetries?: number;
}

const DEFAULT_USER_AGENT =
  'Mozilla/5.0 (compatible; CheevomaxBot/0.1; +https://cheevomax.fyi)';

interface RawCommunityAchievement {
  api_name?: string;
  name?: string;
  description?: string;
  hidden?: boolean | number;
  archived?: boolean;
  icon_achieved?: string;
  icon_unachieved?: string;
}

interface GroupContainer {
  groups: Array<{ achievements?: RawCommunityAchievement[] }>;
}

function findGroupContainer(node: unknown, depth = 0): GroupContainer | null {
  if (!node || typeof node !== 'object' || depth > 16) return null;
  const record = node as Record<string, unknown>;

  const groups = record.groups;
  if (
    Array.isArray(groups) &&
    groups.length > 0 &&
    groups.every(
      (g) =>
        g != null &&
        typeof g === 'object' &&
        Array.isArray((g as { achievements?: unknown }).achievements),
    )
  ) {
    return record as unknown as GroupContainer;
  }

  for (const key of Object.keys(record)) {
    const found = findGroupContainer(record[key], depth + 1);
    if (found) return found;
  }
  return null;
}

function extractSsrData(html: string): unknown {
  const match = html.match(
    /<script[^>]*\bid=["']valve-ssr-data["'][^>]*>([\s\S]*?)<\/script>/i,
  );
  if (!match || match[1] === undefined) {
    throw new Error('valve-ssr-data script not found');
  }
  return JSON.parse(match[1]);
}

/**
 * Parse achievement details from a Steam community stats page
 * (`steamcommunity.com/stats/{appid}/achievements`).
 *
 * Unlike GetSchemaForGame, the embedded SSR payload includes a `description`
 * for hidden achievements, so this is our source for them. Returns an empty
 * array (rather than throwing) when the payload is missing or unexpected.
 */
export function parseCommunityAchievements(html: string): CommunityAchievement[] {
  let root: unknown;
  try {
    root = extractSsrData(html);
  } catch {
    return [];
  }

  const renderContext = (root as { renderContext?: unknown })?.renderContext as
    | Record<string, unknown>
    | undefined;
  let queryData: unknown = renderContext?.queryData;
  if (typeof queryData === 'string') {
    try {
      queryData = JSON.parse(queryData);
    } catch {
      queryData = undefined;
    }
  }

  const container =
    findGroupContainer(queryData) ?? findGroupContainer(root) ?? null;
  if (!container) return [];

  const out: CommunityAchievement[] = [];
  for (const group of container.groups) {
    for (const raw of group.achievements ?? []) {
      if (!raw || typeof raw.api_name !== 'string') continue;
      out.push({
        apiName: raw.api_name,
        name: typeof raw.name === 'string' ? raw.name : null,
        description:
          typeof raw.description === 'string' && raw.description.length > 0
            ? raw.description
            : null,
        hidden: raw.hidden === true || raw.hidden === 1,
        archived: raw.archived === true,
        icon: raw.icon_achieved ?? null,
        iconGray: raw.icon_unachieved ?? null,
      });
    }
  }
  return out;
}

export class CommunityClient {
  private readonly fetchImpl: typeof fetch;
  private readonly maxRetries: number;
  private readonly userAgent: string;

  constructor(private readonly options: CommunityClientOptions) {
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.maxRetries = options.maxRetries ?? 3;
    this.userAgent = options.userAgent ?? DEFAULT_USER_AGENT;
  }

  /**
   * Fetch and parse a game's community achievement page. Throws SteamHttpError
   * on a non-OK response (after retrying 429/5xx).
   */
  async getAchievements(appid: number): Promise<CommunityAchievement[]> {
    const url = `${this.options.baseUrl}/stats/${appid}/achievements`;
    return parseCommunityAchievements(await this.requestHtml(url));
  }

  private async requestHtml(url: string, attempt = 0): Promise<string> {
    await this.options.bucket.take();

    const controller = new AbortController();
    const timeout = setTimeout(
      () => controller.abort(),
      this.options.timeoutMs,
    );

    let response: Response;
    try {
      response = await this.fetchImpl(url, {
        headers: { 'User-Agent': this.userAgent },
        signal: controller.signal,
      });
    } catch (error) {
      if (attempt < this.maxRetries) {
        await this.backoff(attempt);
        return this.requestHtml(url, attempt + 1);
      }
      throw error;
    } finally {
      clearTimeout(timeout);
    }

    if (response.status === 429 || response.status >= 500) {
      if (attempt < this.maxRetries) {
        await this.backoff(attempt);
        return this.requestHtml(url, attempt + 1);
      }
      throw new SteamHttpError(response.status, url);
    }
    if (!response.ok) {
      throw new SteamHttpError(response.status, url);
    }

    return response.text();
  }

  private async backoff(attempt: number): Promise<void> {
    const base = 1000 * 2 ** attempt;
    const jitter = Math.random() * 500;
    await new Promise((r) => setTimeout(r, base + jitter));
  }
}
