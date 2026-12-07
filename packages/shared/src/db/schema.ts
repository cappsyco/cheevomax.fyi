import {
  bigint,
  double,
  index,
  int,
  mediumtext,
  mysqlTable,
  primaryKey,
  text,
  uniqueIndex,
  varchar,
} from 'drizzle-orm/mysql-core';

// Timestamps are Unix epoch milliseconds. bigint uses number mode because all
// values are within JavaScript's safe integer range.

export const users = mysqlTable('users', {
  id: int('id').autoincrement().primaryKey(),
  steamId: varchar('steam_id', { length: 17 }).notNull().unique(),
  username: text('username'),
  avatarUrl: text('avatar_url'),
  createdAt: bigint('created_at', { mode: 'number' }).notNull(),
});

/** Server-side login sessions. The cookie carries only the random id. */
export const sessions = mysqlTable(
  'sessions',
  {
    id: varchar('id', { length: 64 }).primaryKey(),
    userId: int('user_id')
      .notNull()
      .references(() => users.id),
    createdAt: bigint('created_at', { mode: 'number' }).notNull(),
    expiresAt: bigint('expires_at', { mode: 'number' }).notNull(),
  },
  (t) => [index('idx_sessions_user').on(t.userId)],
);

export const games = mysqlTable('games', {
  appid: int('appid').primaryKey(),
  name: text('name'),
  releaseDate: text('release_date'),
  iconUrl: text('icon_url'),
  headerImage: text('header_image'),
  genre: text('genre'),
  totalAchievements: int('total_achievements'),
  /** Comma-separated Steam store tags (from the store page), when known. */
  tags: text('tags'),
  /**
   * Where the row came from: owned games are 'library'; Discover candidates are
   * 'discover'. Null for rows seeded before this column existed.
   */
  source: varchar('source', { length: 32 }),
  createdAt: bigint('created_at', { mode: 'number' }),
  updatedAt: bigint('updated_at', { mode: 'number' }),
});

/**
 * Cache of Steam store tags per app, scraped from the store page. Steam's
 * appdetails `filters=tags` endpoint is dead, so tags come from HTML. Scraping
 * is ~1 request per game, so rows are kept forever and only refetched when
 * missing/stale. Tags are stored comma-separated (", " delimiter).
 */
export const steamTags = mysqlTable('steam_tags', {
  appid: int('appid').primaryKey(),
  tags: text('tags'),
  fetchedAt: bigint('fetched_at', { mode: 'number' }).notNull(),
});

/**
 * Cache of "more like this" candidate appids per profile game. Comma-separated,
 * in Steam's relevance order. Cached like tags.
 */
export const steamMoreLike = mysqlTable('steam_more_like', {
  appid: int('appid').primaryKey(),
  candidates: text('candidates').notNull(),
  fetchedAt: bigint('fetched_at', { mode: 'number' }).notNull(),
});

export const crawlQueue = mysqlTable(
  'crawl_queue',
  {
    appid: int('appid')
      .primaryKey()
      .references(() => games.appid),
    source: varchar('source', { length: 32 }).notNull().default('bootstrap'),
    userCount: int('user_count').notNull().default(0),
    priorityScore: double('priority_score').notNull().default(0),
    nextCrawlAt: bigint('next_crawl_at', { mode: 'number' }).notNull(),
    lastCrawledAt: bigint('last_crawled_at', { mode: 'number' }),
    lastAttemptAt: bigint('last_attempt_at', { mode: 'number' }),
    consecutiveFailures: int('consecutive_failures').notNull().default(0),
    lastPctChange: double('last_pct_change'),
    addedAt: bigint('added_at', { mode: 'number' }).notNull(),
  },
  (t) => [index('idx_crawl_queue_due').on(t.nextCrawlAt)],
);

export const achievementPctHistory = mysqlTable(
  'achievement_pct_history',
  {
    id: int('id').autoincrement().primaryKey(),
    appid: int('appid').notNull(),
    achievementApiName: varchar('achievement_api_name', { length: 255 }).notNull(),
    globalPct: double('global_pct').notNull(),
    capturedAt: bigint('captured_at', { mode: 'number' }).notNull(),
  },
  (t) => [
    uniqueIndex('uq_pct_history').on(t.appid, t.achievementApiName, t.capturedAt),
    index('idx_pct_history_game').on(t.appid, t.achievementApiName, t.capturedAt),
  ],
);

export const achievementStats = mysqlTable(
  'achievement_stats',
  {
    appid: int('appid').notNull(),
    achievementApiName: varchar('achievement_api_name', { length: 255 }).notNull(),
    displayName: text('display_name'),
    description: text('description'),
    hidden: int('hidden'),
    icon: text('icon'),
    icongray: text('icongray'),
    globalPct: double('global_pct'),
    conditionalRarity: double('conditional_rarity'),
    gateDefinition: text('gate_definition'),
    velocityRecent: double('velocity_recent'),
    earliestObservedUnlock: bigint('earliest_observed_unlock', { mode: 'number' }),
    inferredAddedAt: bigint('inferred_added_at', { mode: 'number' }),
    addedAtSource: text('added_at_source'),
    nlpDifficultyPrior: double('nlp_difficulty_prior'),
    nlpFlags: text('nlp_flags'),
    conflictsWith: text('conflicts_with'),
    unobtainableFlag: int('unobtainable_flag').notNull().default(0),
    priorDifficulty: double('prior_difficulty'),
    calibratedDifficulty: double('calibrated_difficulty'),
    finalDifficulty: double('final_difficulty'),
    confidence: double('confidence'),
    evidence: text('evidence'),
    scoringVersion: varchar('scoring_version', { length: 64 }),
    lastUpdated: bigint('last_updated', { mode: 'number' }),
  },
  (t) => [primaryKey({ columns: [t.appid, t.achievementApiName] })],
);

export const schemaSnapshots = mysqlTable(
  'schema_snapshots',
  {
    id: int('id').autoincrement().primaryKey(),
    appid: int('appid').notNull(),
    schemaVersion: varchar('schema_version', { length: 255 }),
    rawJson: mediumtext('raw_json').notNull(),
    capturedAt: bigint('captured_at', { mode: 'number' }).notNull(),
  },
  (t) => [index('idx_schema_snapshots_game').on(t.appid, t.capturedAt)],
);

export const gamePlayerEstimates = mysqlTable('game_player_estimates', {
  appid: int('appid').primaryKey(),
  estimatedPlayers: int('estimated_players'),
  method: varchar('method', { length: 32 }),
  confidence: double('confidence'),
  computedAt: bigint('computed_at', { mode: 'number' }),
});

export const userGameProgress = mysqlTable(
  'user_game_progress',
  {
    id: int('id').autoincrement().primaryKey(),
    userId: int('user_id')
      .notNull()
      .references(() => users.id),
    appid: int('appid').notNull(),
    unlockedCount: int('unlocked_count').notNull().default(0),
    totalCount: int('total_count'),
    playtimeMinutes: int('playtime_minutes'),
    lastSynced: bigint('last_synced', { mode: 'number' }),
  },
  (t) => [uniqueIndex('uq_user_game_progress').on(t.userId, t.appid)],
);

export const userAchievements = mysqlTable(
  'user_achievements',
  {
    id: int('id').autoincrement().primaryKey(),
    userId: int('user_id')
      .notNull()
      .references(() => users.id),
    appid: int('appid').notNull(),
    achievementApiName: varchar('achievement_api_name', { length: 255 }).notNull(),
    unlocked: int('unlocked').notNull().default(0),
    unlockedAt: bigint('unlocked_at', { mode: 'number' }),
  },
  (t) => [uniqueIndex('uq_user_achievements').on(t.userId, t.appid, t.achievementApiName)],
);

export const discoverBlacklist = mysqlTable(
  'discover_blacklist',
  {
    id: int('id').autoincrement().primaryKey(),
    userId: int('user_id')
      .notNull()
      .references(() => users.id),
    /** Appid of a candidate to hide from discover results. */
    appid: int('appid').notNull(),
    createdAt: bigint('created_at', { mode: 'number' }).notNull(),
  },
  (t) => [uniqueIndex('uq_discover_blacklist').on(t.userId, t.appid)],
);

export const discoverProfileBlacklist = mysqlTable(
  'discover_profile_blacklist',
  {
    id: int('id').autoincrement().primaryKey(),
    userId: int('user_id')
      .notNull()
      .references(() => users.id),
    /** Appid of a completed game that should not influence discover matching. */
    appid: int('appid').notNull(),
    createdAt: bigint('created_at', { mode: 'number' }).notNull(),
  },
  (t) => [uniqueIndex('uq_discover_profile_blacklist').on(t.userId, t.appid)],
);

/** Last completed Discover refresh per user, keyed by the profile it used. */
export const discoverRefreshState = mysqlTable('discover_refresh_state', {
  userId: int('user_id')
    .primaryKey()
    .references(() => users.id),
  profileFingerprint: varchar('profile_fingerprint', { length: 64 }).notNull(),
  refreshedAt: bigint('refreshed_at', { mode: 'number' }).notNull(),
});

export const librarySyncJobs = mysqlTable('library_sync_jobs', {
  jobId: varchar('job_id', { length: 36 }).primaryKey(),
  userId: int('user_id')
    .notNull()
    .references(() => users.id),
  steamId: varchar('steam_id', { length: 17 }).notNull(),
  targetAppids: mediumtext('target_appids').notNull(),
  owned: int('owned').notNull(),
  total: int('total').notNull(),
  processed: int('processed').notNull().default(0),
  withAchievements: int('with_achievements').notNull().default(0),
  unavailable: int('unavailable').notNull().default(0),
  failed: int('failed').notNull().default(0),
  skipped: int('skipped').notNull(),
  complete: int('complete').notNull().default(0),
  updatedAt: bigint('updated_at', { mode: 'number' }).notNull(),
});

export const playtimeSnapshots = mysqlTable(
  'playtime_snapshots',
  {
    id: int('id').autoincrement().primaryKey(),
    userId: int('user_id')
      .notNull()
      .references(() => users.id),
    appid: int('appid').notNull(),
    playtimeMinutes: int('playtime_minutes').notNull(),
    capturedAt: bigint('captured_at', { mode: 'number' }).notNull(),
  },
  (t) => [index('idx_playtime_snapshots_user').on(t.userId, t.appid, t.capturedAt)],
);

export type Game = typeof games.$inferSelect;
export type SteamTagsRow = typeof steamTags.$inferSelect;
export type CrawlQueueRow = typeof crawlQueue.$inferSelect;
export type NewCrawlQueueRow = typeof crawlQueue.$inferInsert;
export type PctHistoryRow = typeof achievementPctHistory.$inferSelect;
export type User = typeof users.$inferSelect;
export type UserGameProgressRow = typeof userGameProgress.$inferSelect;
