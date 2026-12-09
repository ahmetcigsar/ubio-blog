ALTER TABLE `comments` ADD `notify` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `links` ADD `followers_updated_at` integer;--> statement-breakpoint
ALTER TABLE `media_items` ADD `slug` text;--> statement-breakpoint
CREATE UNIQUE INDEX `media_slug_idx` ON `media_items` (`slug`);