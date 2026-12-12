CREATE TABLE `post_autosaves` (
	`post_id` integer PRIMARY KEY NOT NULL,
	`data` text NOT NULL,
	`updated_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`post_id`) REFERENCES `posts`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
ALTER TABLE `post_revisions` ADD `meta` text;--> statement-breakpoint
ALTER TABLE `post_revisions` ADD `published` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `post_translations` ADD `series` text;--> statement-breakpoint
ALTER TABLE `posts` ADD `content_updated_at` integer;--> statement-breakpoint
ALTER TABLE `posts` ADD `deleted_at` integer;--> statement-breakpoint
-- Mevcut yazılarda metin tarihi, son kayıt tarihiyle başlar.
UPDATE `posts` SET `content_updated_at` = `updated_at`;