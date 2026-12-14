CREATE TABLE `font_files` (
	`id` text PRIMARY KEY NOT NULL,
	`family` text NOT NULL,
	`subset` text NOT NULL,
	`weight` text NOT NULL,
	`unicode_range` text NOT NULL,
	`data` blob NOT NULL,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL
);
--> statement-breakpoint
CREATE INDEX `font_files_family_idx` ON `font_files` (`family`);