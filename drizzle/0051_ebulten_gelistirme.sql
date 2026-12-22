-- E-bülten: gönderilmeyecek adresler, abonelik sayaçları, kişinin seçtiği sıklık ve kategoriler, onay kuyruğu, çok dilli bültenler, aylık özet, duraklatma ve hoş geldin dizisi.
CREATE TABLE `newsletter_stats` (
	`day` text NOT NULL,
	`kind` text NOT NULL,
	`source` text DEFAULT '' NOT NULL,
	`n` integer DEFAULT 0 NOT NULL,
	PRIMARY KEY(`day`, `kind`, `source`)
);
--> statement-breakpoint
CREATE TABLE `newsletter_step_sends` (
	`step_id` integer NOT NULL,
	`subscriber_id` integer NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	`sent_at` integer,
	PRIMARY KEY(`step_id`, `subscriber_id`),
	FOREIGN KEY (`step_id`) REFERENCES `newsletter_steps`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`subscriber_id`) REFERENCES `subscribers`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `newsletter_steps` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`delay_days` integer DEFAULT 1 NOT NULL,
	`subject` text DEFAULT '' NOT NULL,
	`body` text DEFAULT '' NOT NULL,
	`i18n` text DEFAULT '{}' NOT NULL,
	`enabled` integer DEFAULT false NOT NULL,
	`active_since` integer,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `newsletter_suppressions` (
	`hash` text PRIMARY KEY NOT NULL,
	`reason` text DEFAULT 'unsubscribed' NOT NULL,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL
);
--> statement-breakpoint
ALTER TABLE `newsletter_issues` ADD `preheader` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `newsletter_issues` ADD `translations` text DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE `newsletter_issues` ADD `cadence` text DEFAULT 'weekly' NOT NULL;--> statement-breakpoint
ALTER TABLE `newsletter_issues` ADD `includes_default` integer DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE `newsletter_issues` ADD `left_count` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `newsletter_issues` ADD `pause_reason` text;--> statement-breakpoint
ALTER TABLE `subscribers` ADD `source` text;--> statement-breakpoint
ALTER TABLE `subscribers` ADD `frequency` text DEFAULT 'default' NOT NULL;--> statement-breakpoint
ALTER TABLE `subscribers` ADD `categories` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE `subscribers` ADD `confirm_sent_at` integer;--> statement-breakpoint
ALTER TABLE `subscribers` ADD `confirm_tries` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `subscribers` ADD `bounces` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `subscribers` ADD `stopped_at` integer;--> statement-breakpoint
ALTER TABLE `subscribers` ADD `stop_reason` text;--> statement-breakpoint
ALTER TABLE `subscribers` ADD `pending_email` text;--> statement-breakpoint
ALTER TABLE `subscribers` ADD `email_token` text;--> statement-breakpoint
CREATE UNIQUE INDEX `subscriber_email_token_idx` ON `subscribers` (`email_token`);--> statement-breakpoint
-- Önceden bekleyen kayıtlara onay e-postası gitmiştir: kuyruğa yeniden girmesinler.
UPDATE `subscribers` SET `confirm_sent_at` = `created_at` WHERE `confirmed_at` IS NULL;
