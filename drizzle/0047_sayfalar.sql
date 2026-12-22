-- Sayfalar kendi tablolarına taşınır: taslak, zamanlama, çöp kutusu, sürümler, dile göre adres, üst sayfa ve parola.
-- Üretilen dosyada sıra değişti (başvurulan tablo önce) ve sona var olan sayfaların taşınması eklendi.
CREATE TABLE `site_pages` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`status` text DEFAULT 'draft' NOT NULL,
	`published_at` integer,
	`parent_id` integer,
	`kind` text DEFAULT 'page' NOT NULL,
	`layout` text DEFAULT 'narrow' NOT NULL,
	`toc` integer DEFAULT false NOT NULL,
	`show_date` integer DEFAULT true NOT NULL,
	`show_children` integer DEFAULT true NOT NULL,
	`cover_image_id` text,
	`seo_noindex` integer DEFAULT false NOT NULL,
	`password_hash` text,
	`preview_token` text,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch()) NOT NULL,
	`deleted_at` integer,
	FOREIGN KEY (`parent_id`) REFERENCES `site_pages`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`cover_image_id`) REFERENCES `images`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE TABLE `site_page_autosaves` (
	`page_id` integer PRIMARY KEY NOT NULL,
	`data` text NOT NULL,
	`updated_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`page_id`) REFERENCES `site_pages`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `site_page_revisions` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`page_id` integer NOT NULL,
	`locale` text NOT NULL,
	`title` text NOT NULL,
	`body` text NOT NULL,
	`meta` text,
	`published` integer DEFAULT false NOT NULL,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`page_id`) REFERENCES `site_pages`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `site_page_revision_idx` ON `site_page_revisions` (`page_id`,`locale`,`created_at`);
--> statement-breakpoint
CREATE TABLE `site_page_translations` (
	`page_id` integer NOT NULL,
	`locale` text NOT NULL,
	`title` text DEFAULT '' NOT NULL,
	`slug` text NOT NULL,
	`excerpt` text,
	`body` text DEFAULT '' NOT NULL,
	`seo_title` text,
	`seo_description` text,
	`focus_keyword` text,
	`content_updated_at` integer DEFAULT (unixepoch()) NOT NULL,
	`seo_cache` text,
	PRIMARY KEY(`page_id`, `locale`),
	FOREIGN KEY (`page_id`) REFERENCES `site_pages`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `site_page_slug_idx` ON `site_page_translations` (`locale`,`slug`);
--> statement-breakpoint
CREATE INDEX `site_page_parent_idx` ON `site_pages` (`parent_id`);
--> statement-breakpoint
-- Eski sayfalar (`pages` tablosunda `sayfa:<adres>` anahtarıyla) yeni tablolara taşınır: hepsi yayındaydı, adresleri her dilde aynıydı.
-- Dilleri eşleştirmek için anahtar geçici olarak preview_token sütununda durur.
INSERT INTO `site_pages` (`status`, `published_at`, `preview_token`, `created_at`, `updated_at`, `seo_noindex`)
SELECT 'published', min(p.`updated_at`), p.`key`, min(p.`updated_at`), max(p.`updated_at`),
	coalesce((SELECT json_extract(s.`value`, '$."' || p.`key` || '".noindex') FROM `settings` s WHERE s.`key` = 'seoPages' AND json_valid(s.`value`)), 0)
FROM `pages` p WHERE p.`key` LIKE 'sayfa:%' GROUP BY p.`key` ORDER BY min(p.`updated_at`), p.`key`;
--> statement-breakpoint
INSERT INTO `site_page_translations` (`page_id`, `locale`, `title`, `slug`, `body`, `content_updated_at`, `seo_title`, `seo_description`)
SELECT n.`id`, p.`locale`, p.`title`, substr(p.`key`, 7), p.`body`, p.`updated_at`,
	(SELECT json_extract(s.`value`, '$."' || p.`key` || '".title."' || p.`locale` || '"') FROM `settings` s WHERE s.`key` = 'seoPages' AND json_valid(s.`value`)),
	(SELECT json_extract(s.`value`, '$."' || p.`key` || '".description."' || p.`locale` || '"') FROM `settings` s WHERE s.`key` = 'seoPages' AND json_valid(s.`value`))
FROM `pages` p INNER JOIN `site_pages` n ON n.`preview_token` = p.`key`;
--> statement-breakpoint
UPDATE `site_pages` SET `preview_token` = NULL;
--> statement-breakpoint
UPDATE `settings` SET `value` = (SELECT json_group_object(e.`key`, json(e.`value`)) FROM json_each(`settings`.`value`) e WHERE e.`type` = 'object' AND e.`key` NOT LIKE 'sayfa:%')
WHERE `key` = 'seoPages' AND json_valid(`value`) AND json_type(`value`) = 'object';
--> statement-breakpoint
DELETE FROM `pages` WHERE `key` LIKE 'sayfa:%';