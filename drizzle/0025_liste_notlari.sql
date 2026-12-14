ALTER TABLE `list_items` ADD `note` text;--> statement-breakpoint
ALTER TABLE `list_items` ADD `i18n` text DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE `lists` ADD `position` integer DEFAULT 0 NOT NULL;