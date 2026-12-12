-- SEO modülü: yazı başına dizin dışı bırakma ve canonical adres, yönlendirme türü ve sayaçları, 404 izleyici.
ALTER TABLE `posts` ADD `seo_noindex` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `post_translations` ADD `canonical_url` text;--> statement-breakpoint
ALTER TABLE `redirects` ADD `code` integer DEFAULT 301 NOT NULL;--> statement-breakpoint
ALTER TABLE `redirects` ADD `manual` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `redirects` ADD `hits` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `redirects` ADD `last_hit_at` integer;--> statement-breakpoint
CREATE TABLE `not_found_log` (
	`path` text PRIMARY KEY NOT NULL,
	`hits` integer DEFAULT 1 NOT NULL,
	`referrer` text,
	`first_seen_at` integer DEFAULT (unixepoch()) NOT NULL,
	`last_seen_at` integer DEFAULT (unixepoch()) NOT NULL
);
--> statement-breakpoint
CREATE INDEX `not_found_seen_idx` ON `not_found_log` (`last_seen_at`);
