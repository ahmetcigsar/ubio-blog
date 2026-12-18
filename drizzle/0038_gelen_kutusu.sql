CREATE TABLE `message_replies` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`message_id` integer NOT NULL,
	`body` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`message_id`) REFERENCES `messages`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `message_reply_idx` ON `message_replies` (`message_id`);--> statement-breakpoint
ALTER TABLE `comments` ADD `spam_reason` text;--> statement-breakpoint
ALTER TABLE `comments` ADD `seen` integer DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE `comments` ADD `edited_at` integer;--> statement-breakpoint
CREATE INDEX `comment_email_idx` ON `comments` (`email`);--> statement-breakpoint
ALTER TABLE `messages` ADD `closed` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `messages` ADD `spam` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `messages` ADD `spam_reason` text;--> statement-breakpoint
ALTER TABLE `messages` ADD `ip_hash` text;--> statement-breakpoint
CREATE INDEX `message_email_idx` ON `messages` (`email`);--> statement-breakpoint
-- Önceden okunmuş, panelden yanıtlanmamış mesajlar büyük olasılıkla başka yoldan yanıtlandı: "Yanıtlanmamış" süzgecini doldurmasın.
UPDATE `messages` SET `closed` = 1 WHERE `read` = 1 AND `replied_at` IS NULL;