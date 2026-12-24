CREATE TABLE `draft_notes` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`post_id` integer,
	`page_id` integer,
	`locale` text NOT NULL,
	`quote` text,
	`body` text NOT NULL,
	`name` text NOT NULL,
	`resolved` integer DEFAULT false NOT NULL,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`post_id`) REFERENCES `posts`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`page_id`) REFERENCES `site_pages`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `draft_note_post_idx` ON `draft_notes` (`post_id`);--> statement-breakpoint
CREATE INDEX `draft_note_page_idx` ON `draft_notes` (`page_id`);--> statement-breakpoint
ALTER TABLE `post_revisions` ADD `label` text;--> statement-breakpoint
ALTER TABLE `posts` ADD `word_goal` integer;--> statement-breakpoint
ALTER TABLE `site_page_revisions` ADD `label` text;