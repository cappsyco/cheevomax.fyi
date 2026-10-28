CREATE TABLE `discover_blacklist` (
	`id` int AUTO_INCREMENT NOT NULL,
	`user_id` int NOT NULL,
	`appid` int NOT NULL,
	`created_at` bigint NOT NULL,
	CONSTRAINT `discover_blacklist_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_discover_blacklist` UNIQUE(`user_id`,`appid`)
);
--> statement-breakpoint
CREATE TABLE `discover_profile_blacklist` (
	`id` int AUTO_INCREMENT NOT NULL,
	`user_id` int NOT NULL,
	`appid` int NOT NULL,
	`created_at` bigint NOT NULL,
	CONSTRAINT `discover_profile_blacklist_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_discover_profile_blacklist` UNIQUE(`user_id`,`appid`)
);
--> statement-breakpoint
ALTER TABLE `discover_blacklist` ADD CONSTRAINT `discover_blacklist_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `discover_profile_blacklist` ADD CONSTRAINT `discover_profile_blacklist_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;