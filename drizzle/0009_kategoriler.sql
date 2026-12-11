CREATE TABLE `categories` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`position` integer DEFAULT 0 NOT NULL,
	`title_tr` text NOT NULL,
	`title_en` text,
	`slug_tr` text NOT NULL,
	`slug_en` text NOT NULL,
	`intro_tr` text,
	`intro_en` text,
	`hidden` integer DEFAULT false NOT NULL,
	`review` integer DEFAULT true NOT NULL,
	`creator_label_tr` text,
	`creator_label_en` text,
	`source` text,
	`tone` text DEFAULT 'signal' NOT NULL,
	`square` integer DEFAULT false NOT NULL,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `category_slug_tr_idx` ON `categories` (`slug_tr`);--> statement-breakpoint
CREATE UNIQUE INDEX `category_slug_en_idx` ON `categories` (`slug_en`);--> statement-breakpoint
ALTER TABLE `media_items` ADD `category_id` integer REFERENCES categories(id);--> statement-breakpoint
ALTER TABLE `media_items` ADD `extras` text;--> statement-breakpoint
CREATE INDEX `media_category_idx` ON `media_items` (`category_id`,`consumed_at`);--> statement-breakpoint
INSERT INTO `categories` (`id`, `position`, `title_tr`, `title_en`, `slug_tr`, `slug_en`, `intro_tr`, `intro_en`, `review`, `creator_label_tr`, `creator_label_en`, `source`, `tone`, `square`) VALUES
	(1, 0, 'İzlediklerim', 'Watched', 'izlediklerim', 'watched', 'Film ve diziler, en yenisi en üstte.', 'Films and series, newest first.', 1, 'Yönetmen', 'Director', 'tmdb', 'watch', 0),
	(2, 1, 'Okuduklarım', 'Read', 'okuduklarim', 'read', 'Okuduğum kitaplar ve kısa notlarım.', 'Books I have read, with short notes.', 1, 'Yazar', 'Author', 'openlibrary', 'read', 0),
	(3, 2, 'Dinlediklerim', 'Listened', 'dinlediklerim', 'listened', 'Albümler, şarkılar ve kayıtlar.', 'Albums, songs and recordings.', 1, 'Sanatçı', 'Artist', 'music', 'listen', 1);--> statement-breakpoint
UPDATE `media_items` SET `category_id` = CASE `kind` WHEN 'book' THEN 2 WHEN 'music' THEN 3 ELSE 1 END WHERE `category_id` IS NULL;--> statement-breakpoint
UPDATE `categories` SET `hidden` = 1 WHERE `id` = 1 AND EXISTS (SELECT 1 FROM `settings` WHERE `key` = 'hidden' AND (',' || `value` || ',') LIKE '%,watched,%');--> statement-breakpoint
UPDATE `categories` SET `hidden` = 1 WHERE `id` = 2 AND EXISTS (SELECT 1 FROM `settings` WHERE `key` = 'hidden' AND (',' || `value` || ',') LIKE '%,read,%');--> statement-breakpoint
UPDATE `categories` SET `hidden` = 1 WHERE `id` = 3 AND EXISTS (SELECT 1 FROM `settings` WHERE `key` = 'hidden' AND (',' || `value` || ',') LIKE '%,listened,%');
