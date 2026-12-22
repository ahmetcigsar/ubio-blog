ALTER TABLE `images` ADD `caption` text;--> statement-breakpoint
ALTER TABLE `images` ADD `credit` text;--> statement-breakpoint
ALTER TABLE `images` ADD `credit_url` text;--> statement-breakpoint
ALTER TABLE `images` ADD `license` text;--> statement-breakpoint
ALTER TABLE `images` ADD `look` text;--> statement-breakpoint
ALTER TABLE `images` ADD `duration` integer;--> statement-breakpoint
ALTER TABLE `images` ADD `versions` text DEFAULT '[]' NOT NULL;