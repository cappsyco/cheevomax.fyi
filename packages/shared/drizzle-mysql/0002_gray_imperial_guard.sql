CREATE TABLE `library_sync_jobs` (
	`job_id` varchar(36) NOT NULL,
	`user_id` int NOT NULL,
	`steam_id` varchar(17) NOT NULL,
	`target_appids` mediumtext NOT NULL,
	`owned` int NOT NULL,
	`total` int NOT NULL,
	`processed` int NOT NULL DEFAULT 0,
	`with_achievements` int NOT NULL DEFAULT 0,
	`unavailable` int NOT NULL DEFAULT 0,
	`failed` int NOT NULL DEFAULT 0,
	`skipped` int NOT NULL,
	`complete` int NOT NULL DEFAULT 0,
	`updated_at` bigint NOT NULL,
	CONSTRAINT `library_sync_jobs_job_id` PRIMARY KEY(`job_id`)
);
--> statement-breakpoint
ALTER TABLE `library_sync_jobs` ADD CONSTRAINT `library_sync_jobs_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;