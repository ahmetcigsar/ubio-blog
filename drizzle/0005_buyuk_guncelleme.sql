CREATE TABLE `link_clicks` (
	`link_id` integer NOT NULL,
	`day` text NOT NULL,
	`n` integer DEFAULT 0 NOT NULL,
	PRIMARY KEY(`link_id`, `day`),
	FOREIGN KEY (`link_id`) REFERENCES `links`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `list_items` (
	`list_id` integer NOT NULL,
	`media_id` integer NOT NULL,
	`position` integer DEFAULT 0 NOT NULL,
	PRIMARY KEY(`list_id`, `media_id`),
	FOREIGN KEY (`list_id`) REFERENCES `lists`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`media_id`) REFERENCES `media_items`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `lists` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`slug` text NOT NULL,
	`title_tr` text NOT NULL,
	`title_en` text,
	`intro_tr` text,
	`intro_en` text,
	`ranked` integer DEFAULT true NOT NULL,
	`published` integer DEFAULT false NOT NULL,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch()) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `list_slug_idx` ON `lists` (`slug`);--> statement-breakpoint
CREATE TABLE `page_views` (
	`path` text NOT NULL,
	`day` text NOT NULL,
	`n` integer DEFAULT 0 NOT NULL,
	PRIMARY KEY(`path`, `day`)
);
--> statement-breakpoint
CREATE INDEX `views_day_idx` ON `page_views` (`day`);--> statement-breakpoint
CREATE TABLE `post_revisions` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`post_id` integer NOT NULL,
	`locale` text NOT NULL,
	`title` text NOT NULL,
	`body` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`post_id`) REFERENCES `posts`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `revision_post_idx` ON `post_revisions` (`post_id`,`locale`,`created_at`);--> statement-breakpoint
CREATE TABLE `redirects` (
	`from_path` text PRIMARY KEY NOT NULL,
	`to_path` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `subscribers` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`email` text NOT NULL,
	`locale` text DEFAULT 'tr' NOT NULL,
	`token` text NOT NULL,
	`confirmed_at` integer,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `subscriber_email_idx` ON `subscribers` (`email`);--> statement-breakpoint
CREATE UNIQUE INDEX `subscriber_token_idx` ON `subscribers` (`token`);--> statement-breakpoint
ALTER TABLE `comments` ADD `parent_id` integer REFERENCES comments(id) ON DELETE cascade;--> statement-breakpoint
ALTER TABLE `links` ADD `clicks` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `media_items` ADD `title_en` text;--> statement-breakpoint
ALTER TABLE `media_items` ADD `status` text DEFAULT 'done' NOT NULL;--> statement-breakpoint
ALTER TABLE `media_items` ADD `times` integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `media_items` ADD `genres` text;--> statement-breakpoint
ALTER TABLE `media_items` ADD `runtime` integer;--> statement-breakpoint
ALTER TABLE `media_items` ADD `overview_tr` text;--> statement-breakpoint
ALTER TABLE `media_items` ADD `overview_en` text;--> statement-breakpoint
ALTER TABLE `media_items` ADD `updated_at` integer;--> statement-breakpoint
ALTER TABLE `post_translations` ADD `seo_title` text;--> statement-breakpoint
ALTER TABLE `post_translations` ADD `seo_description` text;--> statement-breakpoint
ALTER TABLE `posts` ADD `featured` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `posts` ADD `notified_at` integer;--> statement-breakpoint
UPDATE `posts` SET `notified_at` = unixepoch() WHERE `status` = 'published';
