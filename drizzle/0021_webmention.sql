ALTER TABLE `comments` ADD `source` text;--> statement-breakpoint
CREATE INDEX `comment_source_idx` ON `comments` (`source`);