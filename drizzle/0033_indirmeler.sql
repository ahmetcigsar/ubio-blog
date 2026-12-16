CREATE TABLE `download_collections` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`slug` text NOT NULL,
	`token` text NOT NULL,
	`title` text NOT NULL,
	`description` text,
	`i18n` text DEFAULT '{}' NOT NULL,
	`visibility` text DEFAULT 'closed' NOT NULL,
	`password_hash` text,
	`position` integer DEFAULT 0 NOT NULL,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch()) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `download_collection_slug_idx` ON `download_collections` (`slug`);--> statement-breakpoint
CREATE UNIQUE INDEX `download_collection_token_idx` ON `download_collections` (`token`);--> statement-breakpoint
CREATE TABLE `download_days` (
	`download_id` integer NOT NULL,
	`day` text NOT NULL,
	`n` integer DEFAULT 0 NOT NULL,
	PRIMARY KEY(`download_id`, `day`),
	FOREIGN KEY (`download_id`) REFERENCES `downloads`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `download_leads` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`download_id` integer NOT NULL,
	`email` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`download_id`) REFERENCES `downloads`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `download_lead_idx` ON `download_leads` (`download_id`,`email`);--> statement-breakpoint
CREATE TABLE `download_links` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`token` text NOT NULL,
	`download_id` integer,
	`collection_id` integer,
	`label` text,
	`password_hash` text,
	`expires_at` integer,
	`max_downloads` integer,
	`download_count` integer DEFAULT 0 NOT NULL,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`download_id`) REFERENCES `downloads`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`collection_id`) REFERENCES `download_collections`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `download_link_token_idx` ON `download_links` (`token`);--> statement-breakpoint
CREATE INDEX `download_link_file_idx` ON `download_links` (`download_id`);--> statement-breakpoint
CREATE INDEX `download_link_collection_idx` ON `download_links` (`collection_id`);--> statement-breakpoint
CREATE TABLE `download_versions` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`download_id` integer NOT NULL,
	`file_key` text NOT NULL,
	`file_name` text NOT NULL,
	`size` integer NOT NULL,
	`content_type` text NOT NULL,
	`sha256` text NOT NULL,
	`crc32` integer NOT NULL,
	`label` text,
	`note` text,
	`hidden` integer DEFAULT false NOT NULL,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`download_id`) REFERENCES `downloads`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `download_version_idx` ON `download_versions` (`download_id`);--> statement-breakpoint
CREATE TABLE `downloads` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`slug` text NOT NULL,
	`token` text NOT NULL,
	`title` text NOT NULL,
	`description` text,
	`i18n` text DEFAULT '{}' NOT NULL,
	`visibility` text DEFAULT 'closed' NOT NULL,
	`password_hash` text,
	`collection_id` integer,
	`require_email` integer DEFAULT false NOT NULL,
	`expires_at` integer,
	`max_downloads` integer,
	`download_count` integer DEFAULT 0 NOT NULL,
	`version_id` integer,
	`position` integer DEFAULT 0 NOT NULL,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`collection_id`) REFERENCES `download_collections`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `download_slug_idx` ON `downloads` (`slug`);--> statement-breakpoint
CREATE UNIQUE INDEX `download_token_idx` ON `downloads` (`token`);--> statement-breakpoint
CREATE INDEX `download_collection_idx` ON `downloads` (`collection_id`);