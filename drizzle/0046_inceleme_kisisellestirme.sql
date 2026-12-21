-- İncelemelerin kişiselleştirilmesi: derlemeler; incelemede rozet, türe özel bilgiler, bağlantılar ve puan geçmişi; kategoride ölçek, renk ve simge; okuyucunun ölçüt puanları.
CREATE TABLE `review_collections` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`position` integer DEFAULT 0 NOT NULL,
	`title` text NOT NULL,
	`slug` text NOT NULL,
	`intro` text,
	`i18n` text DEFAULT '{}' NOT NULL,
	`rule` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL
);
--> statement-breakpoint
ALTER TABLE `post_reviews` ADD `badge` integer;--> statement-breakpoint
ALTER TABLE `post_reviews` ADD `facts` text DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE `post_reviews` ADD `links` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE `post_reviews` ADD `history` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE `review_categories` ADD `scale` text;--> statement-breakpoint
ALTER TABLE `review_categories` ADD `color` text;--> statement-breakpoint
ALTER TABLE `review_categories` ADD `icon` text;--> statement-breakpoint
ALTER TABLE `review_votes` ADD `scores` text DEFAULT '{}' NOT NULL;