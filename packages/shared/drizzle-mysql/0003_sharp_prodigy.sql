CREATE TABLE `steam_tags` (
	`appid` int NOT NULL,
	`tags` text,
	`fetched_at` bigint NOT NULL,
	CONSTRAINT `steam_tags_appid` PRIMARY KEY(`appid`)
);
--> statement-breakpoint
ALTER TABLE `games` ADD `tags` text;--> statement-breakpoint
ALTER TABLE `games` ADD `source` varchar(32);