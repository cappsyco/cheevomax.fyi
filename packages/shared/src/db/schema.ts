import {
  sqliteTable,
  integer,
  text,
  real,
  primaryKey,
  uniqueIndex,
  index,
} from 'drizzle-orm/sqlite-core';

// All timestamps are Unix epoch MILLISECONDS (INTEGER), set by application code.
// All percentages are REAL (float64) — full precision is required for S7
// player-count reconstruction.

export const users = sqliteTable('users', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  steamId: text('steam_id').notNull().unique(),
  username: text('username'),
  avatarUrl: text('avatar_url'),
  createdAt: integer('created_at').notNull(),
});

export const games = sqliteTable('games', {
  appid: integer('appid').primaryKey(),
  name: text('name'),
  releaseDate: text('release_date'),
  iconUrl: text('icon_url'),
  headerImage: text('header_image'),
  genre: text('genre'),
  totalAchievements: integer('total_achievements'),
  createdAt: integer('created_at'),
  updatedAt: integer('updated_at'),
});

export const crawlQueue = sqliteTable(
  'crawl_queue',
  {
    appid: integer('appid')
      .primaryKey()
      .references(() => games.appid),
    source: text('source').notNull().default('bootstrap'),
    userCount: integer('user_count').notNull().default(0),
    priorityScore: real('priority_score').notNull().default(0),
    nextCrawlAt: integer('next_crawl_at').notNull(),
    lastCrawledAt: integer('last_crawled_at'),
    lastAttemptAt: integer('last_attempt_at'),
    consecutiveFailures: integer('consecutive_failures').notNull().default(0),
    lastPctChange: real('last_pct_change'),
    addedAt: integer('added_at').notNull(),
  },
  (t) => [index('idx_crawl_queue_due').on(t.nextCrawlAt)],
);

export const achievementPctHistory = sqliteTable(
  'achievement_pct_history',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    appid: integer('appid').notNull(),
    achievementApiName: text('achievement_api_name').notNull(),
    globalPct: real('global_pct').notNull(),
    capturedAt: integer('captured_at').notNull(),
  },
  (t) => [
    uniqueIndex('uq_pct_history').on(t.appid, t.achievementApiName, t.capturedAt),
    index('idx_pct_history_game').on(t.appid, t.achievementApiName, t.capturedAt),
  ],
);

export const achievementStats = sqliteTable(
  'achievement_stats',
  {
    appid: integer('appid').notNull(),
    achievementApiName: text('achievement_api_name').notNull(),
    displayName: text('display_name'),
    description: text('description'),
    hidden: integer('hidden'),
    icon: text('icon'),
    icongray: text('icongray'),
    globalPct: real('global_pct'),
    conditionalRarity: real('conditional_rarity'),
    gateDefinition: text('gate_definition'),
    velocityRecent: real('velocity_recent'),
    earliestObservedUnlock: integer('earliest_observed_unlock'),
    inferredAddedAt: integer('inferred_added_at'),
    addedAtSource: text('added_at_source'),
    nlpDifficultyPrior: real('nlp_difficulty_prior'),
    nlpFlags: text('nlp_flags'),
    conflictsWith: text('conflicts_with'),
    unobtainableFlag: integer('unobtainable_flag').notNull().default(0),
    priorDifficulty: real('prior_difficulty'),
    calibratedDifficulty: real('calibrated_difficulty'),
    finalDifficulty: real('final_difficulty'),
    confidence: real('confidence'),
    evidence: text('evidence'),
    scoringVersion: text('scoring_version'),
    lastUpdated: integer('last_updated'),
  },
  (t) => [primaryKey({ columns: [t.appid, t.achievementApiName] })],
);

export const schemaSnapshots = sqliteTable(
  'schema_snapshots',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    appid: integer('appid').notNull(),
    schemaVersion: text('schema_version'),
    rawJson: text('raw_json').notNull(),
    capturedAt: integer('captured_at').notNull(),
  },
  (t) => [index('idx_schema_snapshots_game').on(t.appid, t.capturedAt)],
);

export const gamePlayerEstimates = sqliteTable('game_player_estimates', {
  appid: integer('appid').primaryKey(),
  estimatedPlayers: integer('estimated_players'),
  method: text('method'),
  confidence: real('confidence'),
  computedAt: integer('computed_at'),
});

export const userGameProgress = sqliteTable(
  'user_game_progress',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id),
    appid: integer('appid').notNull(),
    unlockedCount: integer('unlocked_count').notNull().default(0),
    totalCount: integer('total_count'),
    playtimeMinutes: integer('playtime_minutes'),
    lastSynced: integer('last_synced'),
  },
  (t) => [uniqueIndex('uq_user_game_progress').on(t.userId, t.appid)],
);

export const userAchievements = sqliteTable(
  'user_achievements',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id),
    appid: integer('appid').notNull(),
    achievementApiName: text('achievement_api_name').notNull(),
    unlocked: integer('unlocked').notNull().default(0),
    unlockedAt: integer('unlocked_at'),
  },
  (t) => [
    uniqueIndex('uq_user_achievements').on(t.userId, t.appid, t.achievementApiName),
  ],
);

export const playtimeSnapshots = sqliteTable(
  'playtime_snapshots',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id),
    appid: integer('appid').notNull(),
    playtimeMinutes: integer('playtime_minutes').notNull(),
    capturedAt: integer('captured_at').notNull(),
  },
  (t) => [index('idx_playtime_snapshots_user').on(t.userId, t.appid, t.capturedAt)],
);

export type Game = typeof games.$inferSelect;
export type CrawlQueueRow = typeof crawlQueue.$inferSelect;
export type NewCrawlQueueRow = typeof crawlQueue.$inferInsert;
export type PctHistoryRow = typeof achievementPctHistory.$inferSelect;
export type User = typeof users.$inferSelect;
export type UserGameProgressRow = typeof userGameProgress.$inferSelect;
