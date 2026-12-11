-- Çok dil desteği: dil kayıtları ve İngilizceye özel sütunların dile göre çeviri alanına (i18n) taşınması.
-- Varsayılan dilin (Türkçe) metni tablonun kendi sütununda kalır; diğer diller i18n içinde { "en": { … } } biçiminde durur.
CREATE TABLE `languages` (
	`code` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`dir` text DEFAULT 'ltr' NOT NULL,
	`enabled` integer DEFAULT true NOT NULL,
	`position` integer DEFAULT 0 NOT NULL,
	`messages` text DEFAULT '{}' NOT NULL,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL
);
--> statement-breakpoint
INSERT INTO `languages` (`code`, `name`, `dir`, `enabled`, `position`) VALUES ('tr', 'Türkçe', 'ltr', 1, 0), ('en', 'English', 'ltr', 1, 1);
--> statement-breakpoint

-- Kategoriler
ALTER TABLE `categories` RENAME COLUMN `title_tr` TO `title`;--> statement-breakpoint
ALTER TABLE `categories` RENAME COLUMN `slug_tr` TO `slug`;--> statement-breakpoint
ALTER TABLE `categories` RENAME COLUMN `intro_tr` TO `intro`;--> statement-breakpoint
ALTER TABLE `categories` RENAME COLUMN `creator_label_tr` TO `creator_label`;--> statement-breakpoint
ALTER TABLE `categories` ADD `i18n` text DEFAULT '{}' NOT NULL;--> statement-breakpoint
UPDATE `categories` SET `i18n` = json_object('en', json(json_patch('{}', json_object('title', NULLIF(`title_en`, ''), 'slug', NULLIF(`slug_en`, ''), 'intro', NULLIF(`intro_en`, ''), 'creatorLabel', NULLIF(`creator_label_en`, '')))));--> statement-breakpoint
DROP INDEX `category_slug_en_idx`;--> statement-breakpoint
DROP INDEX `category_slug_tr_idx`;--> statement-breakpoint
CREATE UNIQUE INDEX `category_slug_idx` ON `categories` (`slug`);--> statement-breakpoint
ALTER TABLE `categories` DROP COLUMN `title_en`;--> statement-breakpoint
ALTER TABLE `categories` DROP COLUMN `slug_en`;--> statement-breakpoint
ALTER TABLE `categories` DROP COLUMN `intro_en`;--> statement-breakpoint
ALTER TABLE `categories` DROP COLUMN `creator_label_en`;--> statement-breakpoint

-- Kayıtlar
ALTER TABLE `media_items` RENAME COLUMN `overview_tr` TO `overview`;--> statement-breakpoint
ALTER TABLE `media_items` RENAME COLUMN `note_tr` TO `note`;--> statement-breakpoint
ALTER TABLE `media_items` ADD `i18n` text DEFAULT '{}' NOT NULL;--> statement-breakpoint
UPDATE `media_items` SET `i18n` = json_object('en', json(json_patch('{}', json_object('title', NULLIF(`title_en`, ''), 'overview', NULLIF(`overview_en`, ''), 'note', NULLIF(`note_en`, '')))))
	WHERE COALESCE(`title_en`, '') <> '' OR COALESCE(`overview_en`, '') <> '' OR COALESCE(`note_en`, '') <> '';--> statement-breakpoint
ALTER TABLE `media_items` DROP COLUMN `title_en`;--> statement-breakpoint
ALTER TABLE `media_items` DROP COLUMN `overview_en`;--> statement-breakpoint
ALTER TABLE `media_items` DROP COLUMN `note_en`;--> statement-breakpoint
-- Ek bilgi satırlarında { labelEn } → { labels: { en } }
UPDATE `media_items` SET `extras` = (
	SELECT json_group_array(json(
		CASE WHEN COALESCE(json_extract(e.value, '$.labelEn'), '') <> ''
			THEN json_set(json_remove(e.value, '$.labelEn'), '$.labels', json_object('en', json_extract(e.value, '$.labelEn')))
			ELSE json_remove(e.value, '$.labelEn') END
	)) FROM json_each(`media_items`.`extras`) e
) WHERE `extras` IS NOT NULL AND json_valid(`extras`) AND json_type(`extras`) = 'array';--> statement-breakpoint

-- Listeler
ALTER TABLE `lists` RENAME COLUMN `title_tr` TO `title`;--> statement-breakpoint
ALTER TABLE `lists` RENAME COLUMN `intro_tr` TO `intro`;--> statement-breakpoint
ALTER TABLE `lists` ADD `i18n` text DEFAULT '{}' NOT NULL;--> statement-breakpoint
UPDATE `lists` SET `i18n` = json_object('en', json(json_patch('{}', json_object('title', NULLIF(`title_en`, ''), 'intro', NULLIF(`intro_en`, '')))))
	WHERE COALESCE(`title_en`, '') <> '' OR COALESCE(`intro_en`, '') <> '';--> statement-breakpoint
ALTER TABLE `lists` DROP COLUMN `title_en`;--> statement-breakpoint
ALTER TABLE `lists` DROP COLUMN `intro_en`;--> statement-breakpoint

-- Bağlantılar
ALTER TABLE `links` RENAME COLUMN `label_tr` TO `label`;--> statement-breakpoint
ALTER TABLE `links` ADD `i18n` text DEFAULT '{}' NOT NULL;--> statement-breakpoint
UPDATE `links` SET `i18n` = json_object('en', json_object('label', `label_en`)) WHERE COALESCE(`label_en`, '') <> '';--> statement-breakpoint
ALTER TABLE `links` DROP COLUMN `label_en`;--> statement-breakpoint

-- Site ayarları: taglineTr → tagline, taglineEn → tagline.en (diğer diller tagline.<kod>)
UPDATE `settings` SET `key` = substr(`key`, 1, length(`key`) - 2) || '.en' WHERE `key` IN ('taglineEn', 'jobEn', 'homeTitleEn', 'metaEn');--> statement-breakpoint
UPDATE `settings` SET `key` = substr(`key`, 1, length(`key`) - 2) WHERE `key` IN ('taglineTr', 'jobTr', 'homeTitleTr', 'metaTr');
