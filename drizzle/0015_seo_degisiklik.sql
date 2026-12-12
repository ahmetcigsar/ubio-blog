-- SEO modülü 5: yazıların arama başlığı ve açıklaması değişikliklerinin kaydı (değişikliğin etkisi).
CREATE TABLE `seo_changes` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`post_id` integer,
	`locale` text NOT NULL,
	`path` text NOT NULL,
	`field` text NOT NULL,
	`before` text,
	`after` text,
	`changed_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`post_id`) REFERENCES `posts`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `seo_changes_path_idx` ON `seo_changes` (`path`,`changed_at`);