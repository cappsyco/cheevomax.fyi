CREATE TABLE `achievement_pct_history` (
	`id` int AUTO_INCREMENT NOT NULL,
	`appid` int NOT NULL,
	`achievement_api_name` varchar(255) NOT NULL,
	`global_pct` double NOT NULL,
	`captured_at` bigint NOT NULL,
	CONSTRAINT `achievement_pct_history_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_pct_history` UNIQUE(`appid`,`achievement_api_name`,`captured_at`)
);
--> statement-breakpoint
CREATE TABLE `achievement_stats` (
	`appid` int NOT NULL,
	`achievement_api_name` varchar(255) NOT NULL,
	`display_name` text,
	`description` text,
	`hidden` int,
	`icon` text,
	`icongray` text,
	`global_pct` double,
	`conditional_rarity` double,
	`gate_definition` text,
	`velocity_recent` double,
	`earliest_observed_unlock` bigint,
	`inferred_added_at` bigint,
	`added_at_source` text,
	`nlp_difficulty_prior` double,
	`nlp_flags` text,
	`conflicts_with` text,
	`unobtainable_flag` int NOT NULL DEFAULT 0,
	`prior_difficulty` double,
	`calibrated_difficulty` double,
	`final_difficulty` double,
	`confidence` double,
	`evidence` text,
	`scoring_version` varchar(64),
	`last_updated` bigint,
	CONSTRAINT `achievement_stats_appid_achievement_api_name_pk` PRIMARY KEY(`appid`,`achievement_api_name`)
);
--> statement-breakpoint
CREATE TABLE `crawl_queue` (
	`appid` int NOT NULL,
	`source` varchar(32) NOT NULL DEFAULT 'bootstrap',
	`user_count` int NOT NULL DEFAULT 0,
	`priority_score` double NOT NULL DEFAULT 0,
	`next_crawl_at` bigint NOT NULL,
	`last_crawled_at` bigint,
	`last_attempt_at` bigint,
	`consecutive_failures` int NOT NULL DEFAULT 0,
	`last_pct_change` double,
	`added_at` bigint NOT NULL,
	CONSTRAINT `crawl_queue_appid` PRIMARY KEY(`appid`)
);
--> statement-breakpoint
CREATE TABLE `game_player_estimates` (
	`appid` int NOT NULL,
	`estimated_players` int,
	`method` varchar(32),
	`confidence` double,
	`computed_at` bigint,
	CONSTRAINT `game_player_estimates_appid` PRIMARY KEY(`appid`)
);
--> statement-breakpoint
CREATE TABLE `games` (
	`appid` int NOT NULL,
	`name` text,
	`release_date` text,
	`icon_url` text,
	`header_image` text,
	`genre` text,
	`total_achievements` int,
	`created_at` bigint,
	`updated_at` bigint,
	CONSTRAINT `games_appid` PRIMARY KEY(`appid`)
);
--> statement-breakpoint
CREATE TABLE `playtime_snapshots` (
	`id` int AUTO_INCREMENT NOT NULL,
	`user_id` int NOT NULL,
	`appid` int NOT NULL,
	`playtime_minutes` int NOT NULL,
	`captured_at` bigint NOT NULL,
	CONSTRAINT `playtime_snapshots_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `schema_snapshots` (
	`id` int AUTO_INCREMENT NOT NULL,
	`appid` int NOT NULL,
	`schema_version` varchar(255),
	`raw_json` text NOT NULL,
	`captured_at` bigint NOT NULL,
	CONSTRAINT `schema_snapshots_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `user_achievements` (
	`id` int AUTO_INCREMENT NOT NULL,
	`user_id` int NOT NULL,
	`appid` int NOT NULL,
	`achievement_api_name` varchar(255) NOT NULL,
	`unlocked` int NOT NULL DEFAULT 0,
	`unlocked_at` bigint,
	CONSTRAINT `user_achievements_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_user_achievements` UNIQUE(`user_id`,`appid`,`achievement_api_name`)
);
--> statement-breakpoint
CREATE TABLE `user_game_progress` (
	`id` int AUTO_INCREMENT NOT NULL,
	`user_id` int NOT NULL,
	`appid` int NOT NULL,
	`unlocked_count` int NOT NULL DEFAULT 0,
	`total_count` int,
	`playtime_minutes` int,
	`last_synced` bigint,
	CONSTRAINT `user_game_progress_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_user_game_progress` UNIQUE(`user_id`,`appid`)
);
--> statement-breakpoint
CREATE TABLE `users` (
	`id` int AUTO_INCREMENT NOT NULL,
	`steam_id` varchar(17) NOT NULL,
	`username` text,
	`avatar_url` text,
	`created_at` bigint NOT NULL,
	CONSTRAINT `users_id` PRIMARY KEY(`id`),
	CONSTRAINT `users_steam_id_unique` UNIQUE(`steam_id`)
);
--> statement-breakpoint
ALTER TABLE `crawl_queue` ADD CONSTRAINT `crawl_queue_appid_games_appid_fk` FOREIGN KEY (`appid`) REFERENCES `games`(`appid`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `playtime_snapshots` ADD CONSTRAINT `playtime_snapshots_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `user_achievements` ADD CONSTRAINT `user_achievements_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `user_game_progress` ADD CONSTRAINT `user_game_progress_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `idx_pct_history_game` ON `achievement_pct_history` (`appid`,`achievement_api_name`,`captured_at`);--> statement-breakpoint
CREATE INDEX `idx_crawl_queue_due` ON `crawl_queue` (`next_crawl_at`);--> statement-breakpoint
CREATE INDEX `idx_playtime_snapshots_user` ON `playtime_snapshots` (`user_id`,`appid`,`captured_at`);--> statement-breakpoint
CREATE INDEX `idx_schema_snapshots_game` ON `schema_snapshots` (`appid`,`captured_at`);