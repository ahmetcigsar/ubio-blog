CREATE TABLE `post_categories` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`position` integer DEFAULT 0 NOT NULL,
	`title` text NOT NULL,
	`slug` text NOT NULL,
	`intro` text,
	`i18n` text DEFAULT '{}' NOT NULL,
	`seo` text DEFAULT '{}' NOT NULL,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `post_category_slug_idx` ON `post_categories` (`slug`);--> statement-breakpoint
ALTER TABLE `posts` ADD `category_id` integer REFERENCES post_categories(id) ON DELETE set null;