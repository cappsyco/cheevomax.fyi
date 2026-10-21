import type { TokenBucket } from '../http/token-bucket';
import { SteamHttpError } from './client';

/**
 * Header art for newer Steam games lives under a hashed "store item assets"
 * path (`shared.akamai.steamstatic.com/store_item_assets/steam/apps/{appid}/{hash}/header.jpg`).
 * The legacy `cdn.cloudflare.steamstatic.com/steam/apps/{appid}/header.jpg`
 * path 404s for those titles, and the hash is only discoverable via the store
 * API's `header_image` field. This client fetches that field.
 */
export interface StoreAppDetails {
  appid: number;
  name: string | null;
  headerImage: string | null;
  capsuleImage: string | null;
  releaseDate: string | null;
  /** Steam flags unreleased titles with `release_date.coming_soon`. */
  comingSoon: boolean;
  genres: string[];
  type: string | null;
  /** Store reports a "Steam Achievements" category. */
  hasAchievements: boolean;
  reviewSummary: string | null;
}

export interface StoreClientOptions {
  baseUrl: string;
  timeoutMs: number;
  bucket: TokenBucket;
  language?: string;
  /**
   * Store country code. Without one the API geolocates by IP, and titles that
   * are region-locked or age-gated in the server's region come back
   * `success: false`. Defaults to the US store, which is the most complete.
   */
  countryCode?: string;
  fetchImpl?: typeof fetch;
  maxRetries?: number;
}

interface AppDetailsPayload {
  [appid: string]: {
    success?: boolean;
    data?: {
      name?: string;
      type?: string;
      header_image?: string;
      capsule_image?: string;
      release_date?: { date?: string; coming_soon?: boolean };
      genres?: Array<{ description?: string }>;
      categories?: Array<{ description?: string }>;
    };
  };
}

function mapAppDetails(appid: number, payload: AppDetailsPayload): StoreAppDetails | null {
  const entry = payload[String(appid)];
  const data = entry?.data;
  if (!entry?.success || !data) return null;

  const categories = (data.categories ?? [])
    .map((c) => c.description)
    .filter((c): c is string => typeof c === 'string');

  return {
    appid,
    name: data.name ?? null,
    headerImage: data.header_image ?? null,
    capsuleImage: data.capsule_image ?? null,
    releaseDate: data.release_date?.date ?? null,
    comingSoon: data.release_date?.coming_soon === true,
    genres: (data.genres ?? [])
      .map((g) => g.description)
      .filter((g): g is string => typeof g === 'string' && g.length > 0),
    type: data.type ?? null,
    hasAchievements: categories.includes('Steam Achievements'),
    reviewSummary: null,
  };
}

export class StoreClient {
  private readonly fetchImpl: typeof fetch;
  private readonly maxRetries: number;
  private readonly language: string;
  private readonly countryCode: string;

  constructor(private readonly options: StoreClientOptions) {
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.maxRetries = options.maxRetries ?? 3;
    this.language = options.language ?? 'en';
    this.countryCode = options.countryCode ?? 'us';
  }

  /**
   * Fetch an app's store metadata. Returns null when the store reports the app
   * is unknown/delisted (`success: false`), rather than throwing.
   */
  async getAppDetails(appid: number): Promise<StoreAppDetails | null> {
    const url = new URL(`${this.options.baseUrl}/appdetails`);
    url.searchParams.set('appids', String(appid));
    url.searchParams.set('l', this.language);
    url.searchParams.set('cc', this.countryCode);

    const payload = await this.requestJson<AppDetailsPayload>(url);
    return mapAppDetails(appid, payload);
  }

  private async requestJson<T>(url: URL, attempt = 0): Promise<T> {
    await this.options.bucket.take();

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.options.timeoutMs);

    let response: Response;
    try {
      response = await this.fetchImpl(url, { signal: controller.signal });
    } catch (error) {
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
      throw new SteamHttpError(response.status, url.toString());
    }
    if (!response.ok) {
      throw new SteamHttpError(response.status, url.toString());
    }

    return (await response.json()) as T;
  }

  private async backoff(attempt: number): Promise<void> {
    const base = 1000 * 2 ** attempt;
    const jitter = Math.random() * 500;
    await new Promise((r) => setTimeout(r, base + jitter));
  }
}
