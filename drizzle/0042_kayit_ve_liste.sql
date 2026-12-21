CREATE TABLE `list_trash` (
	`id` integer PRIMARY KEY NOT NULL,
	`title` text NOT NULL,
	`data` text NOT NULL,
	`deleted_at` integer DEFAULT (unixepoch()) NOT NULL
);
--> statement-breakpoint
ALTER TABLE `list_items` ADD `heading` text;--> statement-breakpoint
ALTER TABLE `lists` ADD `rule` text;--> statement-breakpoint
ALTER TABLE `lists` ADD `covers` text;--> statement-breakpoint
ALTER TABLE `media_items` ADD `plays` text;--> statement-breakpoint
ALTER TABLE `media_items` ADD `started_at` integer;