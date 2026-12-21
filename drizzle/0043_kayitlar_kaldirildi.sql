-- Kayıtlar ve Listeler özelliği kaldırıldı: kayıtlar, bölümleri (categories), listeler, tepkiler, çöp kutuları,
-- listelere yazılmış yorumlar, "Şu sıralar" sayfasının metni ve kaldırılan sayfaların sayaçları silinir. Elle düzenlendi (bkz. 0037): göçler işlem içinde çalışır, orada PRAGMA
-- foreign_keys etkisizdir (Cloudflare'de PRAGMA hiç yoktur). Bu yüzden önce liste yorumları silinir (yanıtları da
-- parent_id ile birlikte gider), yorumlar list_id olmadan yeni tabloya taşınır, sonra tablolar çocuktan ebeveyne silinir.
DELETE FROM `comments` WHERE `list_id` IS NOT NULL;--> statement-breakpoint
CREATE TABLE `__new_comments` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`post_id` integer,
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
	`spam_reason` text,
	`seen` integer DEFAULT true NOT NULL,
	`edited_at` integer,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`post_id`) REFERENCES `posts`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`parent_id`) REFERENCES `__new_comments`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `__new_comments`("id", "post_id", "parent_id", "name", "email", "body", "locale", "status", "is_author", "notify", "ip_hash", "source", "spam_reason", "seen", "edited_at", "created_at") SELECT "id", "post_id", "parent_id", "name", "email", "body", "locale", "status", "is_author", "notify", "ip_hash", "source", "spam_reason", "seen", "edited_at", "created_at" FROM `comments`;--> statement-breakpoint
DROP TABLE `comments`;--> statement-breakpoint
ALTER TABLE `__new_comments` RENAME TO `comments`;--> statement-breakpoint
CREATE INDEX `comment_email_idx` ON `comments` (`email`);--> statement-breakpoint
CREATE INDEX `comment_post_idx` ON `comments` (`post_id`,`status`);--> statement-breakpoint
CREATE INDEX `comment_source_idx` ON `comments` (`source`);--> statement-breakpoint
-- Kaldırılan sayfaların (bölümler ve kayıtları, listeler, Şu sıralar, İstatistik, kayıt akışı) adresleri: sayaçlarda,
-- dizin durumunda, arama sorgularında ve kendiliğinden eklenmiş yönlendirmelerde kalan satırları silinir. Varsayılan dilin
-- adresi ön eksizdir, diğerleri dil koduyla başlar; adres sözcükleri yalnızca Türkçe ve İspanyolcada farklıdır.
CREATE TABLE `__gone` (`p` text PRIMARY KEY NOT NULL);--> statement-breakpoint
INSERT OR IGNORE INTO `__gone` (`p`)
SELECT CASE WHEN l.`code` = coalesce((SELECT `value` FROM `settings` WHERE `key` = 'siteLocale'), 'tr') THEN '' ELSE '/' || l.`code` END || '/' || w.`value`
FROM `languages` l, json_each(CASE l.`code` WHEN 'tr' THEN '["simdi","istatistik","listeler","kayitlar.xml"]' WHEN 'es' THEN '["ahora","estadisticas","listas","registro.xml"]' ELSE '["now","stats","lists","log.xml"]' END) w;--> statement-breakpoint
INSERT OR IGNORE INTO `__gone` (`p`) SELECT '/' || `slug` FROM `categories` WHERE `slug` <> '';--> statement-breakpoint
INSERT OR IGNORE INTO `__gone` (`p`)
SELECT '/' || l.`code` || '/' || coalesce(nullif(json_extract(c.`i18n`, '$."' || l.`code` || '".slug'), ''), c.`slug`)
FROM `languages` l, `categories` c WHERE c.`slug` <> '';--> statement-breakpoint
DELETE FROM `page_views` WHERE EXISTS (SELECT 1 FROM `__gone` g WHERE `page_views`.`path` = g.`p` OR substr(`page_views`.`path`, 1, length(g.`p`) + 1) = g.`p` || '/');--> statement-breakpoint
DELETE FROM `ai_traffic` WHERE EXISTS (SELECT 1 FROM `__gone` g WHERE `ai_traffic`.`path` = g.`p` OR substr(`ai_traffic`.`path`, 1, length(g.`p`) + 1) = g.`p` || '/');--> statement-breakpoint
DELETE FROM `index_status` WHERE EXISTS (SELECT 1 FROM `__gone` g WHERE `index_status`.`path` = g.`p` OR substr(`index_status`.`path`, 1, length(g.`p`) + 1) = g.`p` || '/');--> statement-breakpoint
DELETE FROM `seo_changes` WHERE EXISTS (SELECT 1 FROM `__gone` g WHERE `seo_changes`.`path` = g.`p` OR substr(`seo_changes`.`path`, 1, length(g.`p`) + 1) = g.`p` || '/');--> statement-breakpoint
DELETE FROM `search_queries` WHERE EXISTS (SELECT 1 FROM `__gone` g WHERE `search_queries`.`page` = g.`p` OR substr(`search_queries`.`page`, 1, length(g.`p`) + 1) = g.`p` || '/');--> statement-breakpoint
DELETE FROM `redirects` WHERE `manual` = 0 AND EXISTS (SELECT 1 FROM `__gone` g WHERE `redirects`.`to_path` = g.`p` OR substr(`redirects`.`to_path`, 1, length(g.`p`) + 1) = g.`p` || '/');--> statement-breakpoint
DROP TABLE `__gone`;--> statement-breakpoint
DROP TABLE `likes`;--> statement-breakpoint
DROP TABLE `list_items`;--> statement-breakpoint
DROP TABLE `list_trash`;--> statement-breakpoint
DROP TABLE `lists`;--> statement-breakpoint
DROP TABLE `media_trash`;--> statement-breakpoint
DROP TABLE `media_items`;--> statement-breakpoint
DROP TABLE `categories`;--> statement-breakpoint
DELETE FROM `pages` WHERE `key` = 'now';--> statement-breakpoint
DELETE FROM `links` WHERE `kind` = 'sections';--> statement-breakpoint
DELETE FROM `settings` WHERE `key` IN ('module:review', 'module:likes', 'homeTiles', 'menuPostsAt', 'importQueue', 'mediaSync', 'mediaSyncAt', 'mediaSyncError', 'mediaSyncSeen');
