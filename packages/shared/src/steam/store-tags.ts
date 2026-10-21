import type { TokenBucket } from '../http/token-bucket';
import { SteamHttpError } from './client';

/**
 * Store-page tag scraping.
 *
 * Steam's appdetails `filters=tags` endpoint returns an empty array, so the
 * only source for store tags is the store page HTML. `morelike` (similar
 * games) is likewise HTML-only. Both live on the storefront base URL, not the
 * JSON API, and are scraped far more conservatively than the API.
 */

const DEFAULT_USER_AGENT =
  'Mozilla/5.0 (compatible; CheevomaxBot/0.1; +https://cheevomax.fyi)';

/** Tags boilerplate that Steam appends to the tag list and must be dropped. */
const TAG_NOISE = new Set(['+', '(?)']);

/**
 * Review rating order from worst to best. Steam's summary strings vary,
 * but the meaningful buckets are the ones Steam uses.
 */
const REVIEW_ORDER = [
  'overwhelmingly negative',
  'very negative',
  'mostly negative',
  'negative',
  'mixed',
  'positive',
  'mostly positive',
  'very positive',
  'overwhelmingly positive',
] as const;

const REVIEW_MIN_INDEX = REVIEW_ORDER.indexOf('mostly positive');

export function parseReviewSummary(html: string): string | null {
  const match = html.match(/class="[^"]*game_review_summary[^"]*"[^>]*>\s*([^<]+)/i)
    || html.match(/game_review_summary[^>]*>\s*([^<]+)/i);
  if (!match?.[1]) return null;
  const text = match[1].trim().toLowerCase();
  return text.length > 0 ? text : null;
}

export function reviewMeetsMinimum(summary: string | null): boolean {
  if (!summary) return true;
  const idx = REVIEW_ORDER.indexOf(summary as (typeof REVIEW_ORDER)[number]);
  if (idx === -1) return true;
  return idx >= REVIEW_MIN_INDEX;
}

/**
 * Extract store tags from a store page. Tags appear as anchors carrying the
 * `app_tag` class; the first N in the "popular tags" block are the game's
 * most-voted tags followed by any user-specific suggestions. Returns [] when
 * the document has no tags (e.g. non-game apps or a region-gated page).
 */
export function parseStoreTags(html: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const re = /app_tag[^>]*>\s*([^<]+?)\s*</g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(html)) !== null) {
    const tag = (match[1] ?? '').trim();
    if (tag.length === 0 || TAG_NOISE.has(tag)) continue;
    const key = tag.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(tag);
  }
  return out;
}

/**
 * Extract "more like this" candidate appids from the store's recommended page.
 * Ordered by Steam's relevance. Includes the source appid itself, which callers
 * must filter out.
 */
export function parseMoreLike(html: string): number[] {
  const out: number[] = [];
  const seen = new Set<number>();
  const re = /data-ds-appid="(\d+)"/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(html)) !== null) {
    const appid = Number(match[1]);
    if (!Number.isInteger(appid) || seen.has(appid)) continue;
    seen.add(appid);
    out.push(appid);
  }
  return out;
}

export interface StoreTagsClientOptions {
  /** Storefront base, e.g. https://store.steampowered.com */
  baseUrl: string;
  timeoutMs: number;
  bucket: TokenBucket;
  countryCode?: string;
  language?: string;
  userAgent?: string;
  fetchImpl?: typeof fetch;
  maxRetries?: number;
}

/** Steam store renders region/age gates; a mature-content gate can hide tags. */
const MATURE_COOKIE = 'birthtime=0; mature_content=1';

export class StoreTagsClient {
  private readonly fetchImpl: typeof fetch;
  private readonly maxRetries: number;
  private readonly countryCode: string;
  private readonly language: string;
  private readonly userAgent: string;

  constructor(private readonly options: StoreTagsClientOptions) {
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.maxRetries = options.maxRetries ?? 3;
    this.countryCode = options.countryCode ?? 'us';
    this.language = options.language ?? 'en';
    this.userAgent = options.userAgent ?? DEFAULT_USER_AGENT;
  }

  /** Store page HTML for an app, or null on failure. */
  async getStorePageHtml(appid: number): Promise<string | null> {
    const url = new URL(`${this.options.baseUrl}/app/${appid}/`);
    url.searchParams.set('cc', this.countryCode);
    url.searchParams.set('l', this.language);
    try {
      return await this.requestHtml(url);
    } catch {
      return null;
    }
  }

  /** Store tags for an app, or [] when the page has none / is unavailable. */
  async getTags(appid: number): Promise<string[]> {
    const url = new URL(`${this.options.baseUrl}/app/${appid}/`);
    url.searchParams.set('cc', this.countryCode);
    url.searchParams.set('l', this.language);
    return parseStoreTags(await this.requestHtml(url));
  }

  /**
   * "More like this" candidate appids for an appid. Returns [] on failure so a
   * single bad seed cannot abort a discovery run.
   */
  async getMoreLike(appid: number): Promise<number[]> {
    const url = new URL(`${this.options.baseUrl}/recommended/morelike/app/${appid}/`);
    url.searchParams.set('cc', this.countryCode);
    url.searchParams.set('l', this.language);
    try {
      return parseMoreLike(await this.requestHtml(url));
    } catch {
      return [];
    }
  }

  private async requestHtml(url: URL, attempt = 0): Promise<string> {
    await this.options.bucket.take();

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.options.timeoutMs);

    let response: Response;
    try {
      response = await this.fetchImpl(url, {
        headers: {
          'User-Agent': this.userAgent,
          Cookie: MATURE_COOKIE,
          'Accept-Language': `${this.language},en;q=0.8`,
        },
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
      throw new SteamHttpError(response.status, url.toString());
    }
    if (!response.ok) {
      throw new SteamHttpError(response.status, url.toString());
    }

    return response.text();
  }

  private async backoff(attempt: number): Promise<void> {
    const base = 1000 * 2 ** attempt;
    const jitter = Math.random() * 500;
    await new Promise((r) => setTimeout(r, base + jitter));
  }
}
