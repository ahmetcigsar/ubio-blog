-- `ON DELETE SET NULL` elle eklendi: drizzle-kit, ALTER TABLE ile eklenen sütunda bu bölümü yazmıyor; onsuz kapak olarak
-- kullanılan görsel silinemezdi.
CREATE TABLE `download_sources` (
	`download_id` integer NOT NULL,
	`version_id` integer NOT NULL,
	`day` text NOT NULL,
	`source` text NOT NULL,
	`n` integer DEFAULT 0 NOT NULL,
	PRIMARY KEY(`download_id`, `version_id`, `day`, `source`),
	FOREIGN KEY (`download_id`) REFERENCES `downloads`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
ALTER TABLE `downloads` ADD `collection_position` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `downloads` ADD `license` text;--> statement-breakpoint
ALTER TABLE `downloads` ADD `requirements` text;--> statement-breakpoint
ALTER TABLE `downloads` ADD `cover_image_id` text REFERENCES images(id) ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE `downloads` ADD `deleted_at` integer;