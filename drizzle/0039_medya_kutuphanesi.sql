CREATE TABLE `image_trash` (
	`id` text PRIMARY KEY NOT NULL,
	`data` text NOT NULL,
	`deleted_at` integer DEFAULT (unixepoch()) NOT NULL
);
--> statement-breakpoint
ALTER TABLE `images` ADD `alts` text DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE `images` ADD `kind` text DEFAULT 'image' NOT NULL;--> statement-breakpoint
ALTER TABLE `images` ADD `name` text;--> statement-breakpoint
ALTER TABLE `images` ADD `bytes` integer;--> statement-breakpoint
ALTER TABLE `images` ADD `total_bytes` integer;--> statement-breakpoint
ALTER TABLE `images` ADD `hash` text;--> statement-breakpoint
ALTER TABLE `images` ADD `color` text;--> statement-breakpoint
ALTER TABLE `images` ADD `focus_x` integer;--> statement-breakpoint
ALTER TABLE `images` ADD `focus_y` integer;--> statement-breakpoint
ALTER TABLE `images` ADD `tags` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE `images` ADD `backup_key` text;--> statement-breakpoint
CREATE INDEX `images_hash_idx` ON `images` (`hash`);