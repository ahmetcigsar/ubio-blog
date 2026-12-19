CREATE TABLE `follower_history` (
	`link_id` integer NOT NULL,
	`day` text NOT NULL,
	`n` integer NOT NULL,
	PRIMARY KEY(`link_id`, `day`),
	FOREIGN KEY (`link_id`) REFERENCES `links`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `link_click_sources` (
	`link_id` integer NOT NULL,
	`day` text NOT NULL,
	`source` text NOT NULL,
	`n` integer DEFAULT 0 NOT NULL,
	PRIMARY KEY(`link_id`, `day`, `source`),
	FOREIGN KEY (`link_id`) REFERENCES `links`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
ALTER TABLE `links` ADD `kind` text DEFAULT 'auto' NOT NULL;--> statement-breakpoint
ALTER TABLE `links` ADD `icon` text;--> statement-breakpoint
ALTER TABLE `links` ADD `note` text;--> statement-breakpoint
ALTER TABLE `links` ADD `image_id` text REFERENCES images(id) ON DELETE set null;--> statement-breakpoint
ALTER TABLE `links` ADD `featured` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `links` ADD `hide_on` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE `links` ADD `slug` text;--> statement-breakpoint
ALTER TABLE `links` ADD `badge_until` text;--> statement-breakpoint
CREATE UNIQUE INDEX `link_slug_idx` ON `links` (`slug`);--> statement-breakpoint
-- Bağlantılar sayfasının sabit satırları (en yeni yazı, bölümler, iletişim) artık sıralanabilen bloklardır.
-- Eski düzen korunur: en yeni yazı ve bölümler bağlantıların üstünde, iletişim altında.
INSERT INTO `links` (`label`, `url`, `kind`, `position`) VALUES ('', '', 'latest', (SELECT COALESCE(MIN(`position`), 0) - 2 FROM `links`));--> statement-breakpoint
INSERT INTO `links` (`label`, `url`, `kind`, `position`) VALUES ('', '', 'sections', (SELECT MIN(`position`) + 1 FROM `links`));--> statement-breakpoint
INSERT INTO `links` (`label`, `url`, `kind`, `position`) VALUES ('', '', 'contact', (SELECT MAX(`position`) + 1 FROM `links`));--> statement-breakpoint
-- Takipçi geçmişi bugünkü sayılarla başlar.
INSERT INTO `follower_history` (`link_id`, `day`, `n`) SELECT `id`, date(`followers_updated_at`, 'unixepoch'), `followers` FROM `links` WHERE `followers` IS NOT NULL AND `followers_updated_at` IS NOT NULL;
