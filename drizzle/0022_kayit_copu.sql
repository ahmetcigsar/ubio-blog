CREATE TABLE `media_trash` (
	`id` integer PRIMARY KEY NOT NULL,
	`title` text NOT NULL,
	`category_id` integer,
	`image_id` text,
	`data` text NOT NULL,
	`deleted_at` integer DEFAULT (unixepoch()) NOT NULL
);
