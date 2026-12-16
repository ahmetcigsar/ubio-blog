CREATE TABLE `outbox` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`kind` text NOT NULL,
	`payload` text NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	`due_at` integer DEFAULT (unixepoch()) NOT NULL,
	`error` text,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL
);
--> statement-breakpoint
CREATE INDEX `outbox_due_idx` ON `outbox` (`status`,`due_at`);--> statement-breakpoint
CREATE TABLE `referrers` (
	`host` text NOT NULL,
	`day` text NOT NULL,
	`n` integer DEFAULT 0 NOT NULL,
	PRIMARY KEY(`host`, `day`)
);
--> statement-breakpoint
CREATE INDEX `referrers_day_idx` ON `referrers` (`day`);--> statement-breakpoint
CREATE TABLE `search_terms` (
	`term` text NOT NULL,
	`day` text NOT NULL,
	`n` integer DEFAULT 0 NOT NULL,
	`results` integer DEFAULT 0 NOT NULL,
	PRIMARY KEY(`term`, `day`)
);
--> statement-breakpoint
CREATE INDEX `search_terms_day_idx` ON `search_terms` (`day`);--> statement-breakpoint
ALTER TABLE `links` ADD `starts_on` text;--> statement-breakpoint
ALTER TABLE `links` ADD `ends_on` text;--> statement-breakpoint
ALTER TABLE `posts` ADD `live_at` integer;--> statement-breakpoint
ALTER TABLE `posts` ADD `syndicate` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `posts` ADD `syndicated` text;--> statement-breakpoint
UPDATE `posts` SET `live_at` = `published_at` WHERE `status` = 'published' AND `published_at` <= unixepoch();
