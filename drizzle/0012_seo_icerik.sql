-- SEO modülü 2: kayıt ve listelere sayfaya özel SEO ayarları, SEO puanı geçmişi ve Search Console arama verisi.
CREATE TABLE `search_queries` (
	`day` text NOT NULL,
	`page` text NOT NULL,
	`query` text NOT NULL,
	`clicks` integer DEFAULT 0 NOT NULL,
	`impressions` integer DEFAULT 0 NOT NULL,
	`position` real DEFAULT 0 NOT NULL,
	PRIMARY KEY(`day`, `page`, `query`)
);
--> statement-breakpoint
CREATE INDEX `search_queries_page_idx` ON `search_queries` (`page`,`day`);--> statement-breakpoint
CREATE TABLE `seo_scores` (
	`day` text PRIMARY KEY NOT NULL,
	`score` integer NOT NULL,
	`post_average` integer,
	`urls` integer DEFAULT 0 NOT NULL,
	`not_found` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
ALTER TABLE `lists` ADD `seo` text DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE `media_items` ADD `seo` text DEFAULT '{}' NOT NULL;