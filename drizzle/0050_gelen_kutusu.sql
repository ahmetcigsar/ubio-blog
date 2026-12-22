-- Gelen kutusu: erteleme, yıldız, not, yanıt bekleyen yorum, spam tarihi; mesajın dili ve konusu; yanıt e-postalarının durumu.
ALTER TABLE `comments` ADD `needs_reply` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `comments` ADD `spam_at` integer;--> statement-breakpoint
ALTER TABLE `comments` ADD `snoozed_until` integer;--> statement-breakpoint
ALTER TABLE `comments` ADD `starred` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `comments` ADD `note` text;--> statement-breakpoint
ALTER TABLE `comments` ADD `mail_status` text;--> statement-breakpoint
ALTER TABLE `message_replies` ADD `status` text DEFAULT 'sent' NOT NULL;--> statement-breakpoint
ALTER TABLE `message_replies` ADD `error` text;--> statement-breakpoint
ALTER TABLE `messages` ADD `locale` text;--> statement-breakpoint
ALTER TABLE `messages` ADD `topic` text;--> statement-breakpoint
ALTER TABLE `messages` ADD `spam_at` integer;--> statement-breakpoint
ALTER TABLE `messages` ADD `snoozed_until` integer;--> statement-breakpoint
ALTER TABLE `messages` ADD `starred` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `messages` ADD `note` text;