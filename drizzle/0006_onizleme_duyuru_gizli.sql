ALTER TABLE `links` ADD `hidden` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `posts` ADD `announce` integer DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE `posts` ADD `preview_token` text;