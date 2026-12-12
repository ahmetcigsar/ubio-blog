-- SEO modülü 3: yazı başına paylaşım başlığı, açıklaması ve görseli; Google URL denetimi sonuçları.
CREATE TABLE `index_status` (
	`path` text PRIMARY KEY NOT NULL,
	`verdict` text,
	`coverage` text,
	`last_crawl_at` integer,
	`google_canonical` text,
	`user_canonical` text,
	`error` text,
	`checked_at` integer DEFAULT (unixepoch()) NOT NULL
);
--> statement-breakpoint
ALTER TABLE `post_translations` ADD `social_title` text;--> statement-breakpoint
ALTER TABLE `post_translations` ADD `social_description` text;--> statement-breakpoint
ALTER TABLE `posts` ADD `social_image_id` text REFERENCES images(id) ON DELETE set null;