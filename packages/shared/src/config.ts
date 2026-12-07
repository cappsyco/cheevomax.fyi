import { resolve } from 'node:path';
import { config as loadEnv } from 'dotenv';
import { z } from 'zod';
import { repoRoot } from './utils/repo-root';

loadEnv({ path: resolve(repoRoot(), '.env'), quiet: true });

const EnvSchema = z.object({
  STEAM_API_KEY: z.string().min(1).optional(),
  MYSQL_HOST: z.string().default('127.0.0.1'),
  MYSQL_PORT: z.coerce.number().int().positive().default(3306),
  MYSQL_DATABASE: z.string().min(1).default('cheevomax'),
  MYSQL_USER: z.string().min(1).default('root'),
  MYSQL_PASSWORD: z.string().default(''),
  COLLECTOR_LOCK_PATH: z
    .string()
    .default('./data/collector.lock')
    .transform((p) => resolve(repoRoot(), p)),
  TICK_BUDGET: z.coerce.number().int().positive().default(100),
  REQUEST_TIMEOUT_MS: z.coerce.number().int().positive().default(15_000),
  LOCK_STALE_MS: z.coerce
    .number()
    .int()
    .positive()
    .default(30 * 60 * 1000),
  STEAM_API_BASE: z.url().default('https://api.steampowered.com'),
  STEAM_COMMUNITY_BASE: z.url().default('https://steamcommunity.com'),
  STEAM_STORE_API_BASE: z.url().default('https://store.steampowered.com/api'),
  STEAM_STORE_BASE: z.url().default('https://store.steampowered.com'),
  /** Max store-appids scraped for tags per Discover refresh (politeness cap). */
  DISCOVER_TAG_BUDGET: z.coerce.number().int().positive().default(400),
  /** Max candidate games seeded per Discover refresh (highest-consensus first). */
  DISCOVER_MAX_CANDIDATES: z.coerce.number().int().positive().default(200),

  // Web API (apps/api)
  PORT: z.coerce.number().int().positive().default(3000),
  WEB_ORIGIN: z.url().default('http://localhost:5173'),
  PUBLIC_API_URL: z.url().default('http://localhost:3000'),
  SESSION_SECRET: z.string().min(16).optional(),
  SESSION_TTL_MS: z.coerce
    .number()
    .int()
    .positive()
    .default(30 * 24 * 60 * 60 * 1000),
  /**
   * Fastify trustProxy: which upstream hops may set X-Forwarded-* headers.
   * Accepts 'loopback' (default), a comma-separated IP/CIDR list, or 'false'.
   */
  TRUST_PROXY: z.string().default('loopback'),
  LIBRARY_SYNC_BATCH_SIZE: z.coerce.number().int().positive().default(8),
});

export type Config = z.infer<typeof EnvSchema>;

export const config: Config = EnvSchema.parse(process.env);
