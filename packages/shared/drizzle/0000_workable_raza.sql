CREATE TABLE `achievement_pct_history` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`appid` integer NOT NULL,
	`achievement_api_name` text NOT NULL,
	`global_pct` real NOT NULL,
	`captured_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_pct_history` ON `achievement_pct_history` (`appid`,`achievement_api_name`,`captured_at`);--> statement-breakpoint
CREATE INDEX `idx_pct_history_game` ON `achievement_pct_history` (`appid`,`achievement_api_name`,`captured_at`);--> statement-breakpoint
CREATE TABLE `achievement_stats` (
	`appid` integer NOT NULL,
	`achievement_api_name` text NOT NULL,
	`display_name` text,
	`description` text,
	`hidden` integer,
	`icon` text,
	`icongray` text,
	`global_pct` real,
	`conditional_rarity` real,
	`gate_definition` text,
	`velocity_recent` real,
	`earliest_observed_unlock` integer,
	`inferred_added_at` integer,
	`added_at_source` text,
	`nlp_difficulty_prior` real,
	`nlp_flags` text,
	`conflicts_with` text,
	`unobtainable_flag` integer DEFAULT 0 NOT NULL,
	`prior_difficulty` real,
	`calibrated_difficulty` real,
	`final_difficulty` real,
	`confidence` real,
	`evidence` text,
	`last_updated` integer,
	PRIMARY KEY(`appid`, `achievement_api_name`)
);
--> statement-breakpoint
CREATE TABLE `achievement_votes` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` integer NOT NULL,
	`appid` integer NOT NULL,
	`achievement_api_name` text,
	`difficulty_vote` integer,
	`hours_vote` real,
	`created_at` integer,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_achievement_votes` ON `achievement_votes` (`user_id`,`appid`,`achievement_api_name`);--> statement-breakpoint
CREATE TABLE `crawl_queue` (
	`appid` integer PRIMARY KEY NOT NULL,
	`source` text DEFAULT 'bootstrap' NOT NULL,
	`user_count` integer DEFAULT 0 NOT NULL,
	`priority_score` real DEFAULT 0 NOT NULL,
	`next_crawl_at` integer NOT NULL,
	`last_crawled_at` integer,
	`last_attempt_at` integer,
	`consecutive_failures` integer DEFAULT 0 NOT NULL,
	`last_pct_change` real,
	`added_at` integer NOT NULL,
	FOREIGN KEY (`appid`) REFERENCES `games`(`appid`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `idx_crawl_queue_due` ON `crawl_queue` (`next_crawl_at`);--> statement-breakpoint
CREATE TABLE `game_player_estimates` (
	`appid` integer PRIMARY KEY NOT NULL,
	`estimated_players` integer,
	`method` text,
	`confidence` real,
	`computed_at` integer
);
--> statement-breakpoint
CREATE TABLE `games` (
	`appid` integer PRIMARY KEY NOT NULL,
	`name` text,
	`release_date` text,
	`icon_url` text,
	`header_image` text,
	`genre` text,
	`total_achievements` integer,
	`created_at` integer,
	`updated_at` integer
);
--> statement-breakpoint
CREATE TABLE `playtime_snapshots` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` integer NOT NULL,
	`appid` integer NOT NULL,
	`playtime_minutes` integer NOT NULL,
	`captured_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `idx_playtime_snapshots_user` ON `playtime_snapshots` (`user_id`,`appid`,`captured_at`);--> statement-breakpoint
CREATE TABLE `schema_snapshots` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`appid` integer NOT NULL,
	`schema_version` text,
	`raw_json` text NOT NULL,
	`captured_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `idx_schema_snapshots_game` ON `schema_snapshots` (`appid`,`captured_at`);--> statement-breakpoint
CREATE TABLE `user_achievements` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` integer NOT NULL,
	`appid` integer NOT NULL,
	`achievement_api_name` text NOT NULL,
	`unlocked` integer DEFAULT 0 NOT NULL,
	`unlocked_at` integer,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_user_achievements` ON `user_achievements` (`user_id`,`appid`,`achievement_api_name`);--> statement-breakpoint
CREATE TABLE `user_game_progress` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` integer NOT NULL,
	`appid` integer NOT NULL,
	`unlocked_count` integer DEFAULT 0 NOT NULL,
	`total_count` integer,
	`playtime_minutes` integer,
	`last_synced` integer,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_user_game_progress` ON `user_game_progress` (`user_id`,`appid`);--> statement-breakpoint
CREATE TABLE `users` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`steam_id` text NOT NULL,
	`username` text,
	`avatar_url` text,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `users_steam_id_unique` ON `users` (`steam_id`);