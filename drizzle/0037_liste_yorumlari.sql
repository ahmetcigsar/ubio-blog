-- Elle düzeltildi: göçler işlem içinde çalışır, orada PRAGMA foreign_keys etkisizdir (Cloudflare'de PRAGMA hiç yoktur).
-- parent_id bu yüzden eski tabloya değil yeni tablonun kendisine bağlanır: eski tablo silinirken yanıtlar silinmez ve
-- yeniden adlandırınca bağ da yeni adı alır.
CREATE TABLE `__new_comments` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`post_id` integer,
	`list_id` integer,
	`parent_id` integer,
	`name` text NOT NULL,
	`email` text,
	`body` text NOT NULL,
	`locale` text DEFAULT 'tr' NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`is_author` integer DEFAULT false NOT NULL,
	`notify` integer DEFAULT false NOT NULL,
	`ip_hash` text,
	`source` text,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`post_id`) REFERENCES `posts`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`list_id`) REFERENCES `lists`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`parent_id`) REFERENCES `__new_comments`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `__new_comments`("id", "post_id", "parent_id", "name", "email", "body", "locale", "status", "is_author", "notify", "ip_hash", "source", "created_at") SELECT "id", "post_id", "parent_id", "name", "email", "body", "locale", "status", "is_author", "notify", "ip_hash", "source", "created_at" FROM `comments`;--> statement-breakpoint
DROP TABLE `comments`;--> statement-breakpoint
ALTER TABLE `__new_comments` RENAME TO `comments`;--> statement-breakpoint
CREATE INDEX `comment_post_idx` ON `comments` (`post_id`,`status`);--> statement-breakpoint
CREATE INDEX `comment_list_idx` ON `comments` (`list_id`,`status`);--> statement-breakpoint
CREATE INDEX `comment_source_idx` ON `comments` (`source`);--> statement-breakpoint
ALTER TABLE `lists` ADD `comments_open` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `lists` ADD `prompt` text;