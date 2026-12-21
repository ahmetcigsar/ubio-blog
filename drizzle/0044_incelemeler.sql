-- İncelemeler (Reviews modülü): inceleme kategorileri (iki seviye), yazının inceleme bilgisi ve dile göre inceleme metinleri.
-- Üretilen dosyada yalnızca sıra değişti: başvurulan tablo (review_categories) önce oluşturulur.
CREATE TABLE `review_categories` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`parent_id` integer,
	`position` integer DEFAULT 0 NOT NULL,
	`title` text NOT NULL,
	`slug` text NOT NULL,
	`intro` text,
	`i18n` text DEFAULT '{}' NOT NULL,
	`seo` text DEFAULT '{}' NOT NULL,
	`kind` text DEFAULT 'Thing' NOT NULL,
	`criteria` text DEFAULT '[]' NOT NULL,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`parent_id`) REFERENCES `review_categories`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `review_category_parent_idx` ON `review_categories` (`parent_id`);--> statement-breakpoint
CREATE TABLE `post_reviews` (
	`post_id` integer PRIMARY KEY NOT NULL,
	`category_id` integer,
	`rating` integer,
	`scores` text DEFAULT '{}' NOT NULL,
	`creator` text,
	`url` text,
	`disclosure` text,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`post_id`) REFERENCES `posts`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`category_id`) REFERENCES `review_categories`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `post_review_category_idx` ON `post_reviews` (`category_id`);--> statement-breakpoint
ALTER TABLE `post_translations` ADD `review` text;