CREATE TABLE `ai_traffic` (
	`kind` text NOT NULL,
	`name` text NOT NULL,
	`path` text NOT NULL,
	`day` text NOT NULL,
	`n` integer DEFAULT 0 NOT NULL,
	PRIMARY KEY(`kind`, `name`, `path`, `day`)
);
--> statement-breakpoint
CREATE INDEX `ai_traffic_day_idx` ON `ai_traffic` (`day`);--> statement-breakpoint
ALTER TABLE `post_translations` ADD `summary` text;