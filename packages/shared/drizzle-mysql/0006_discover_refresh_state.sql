CREATE TABLE `discover_refresh_state` (
	`user_id` int NOT NULL,
	`profile_fingerprint` varchar(64) NOT NULL,
	`refreshed_at` bigint NOT NULL,
	CONSTRAINT `discover_refresh_state_user_id` PRIMARY KEY(`user_id`)
);
--> statement-breakpoint
ALTER TABLE `discover_refresh_state` ADD CONSTRAINT `discover_refresh_state_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;