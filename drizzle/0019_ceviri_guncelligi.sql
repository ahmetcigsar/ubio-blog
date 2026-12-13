ALTER TABLE `post_translations` ADD `content_updated_at` integer;--> statement-breakpoint
-- Var olan çeviriler yazının metin tarihiyle başlar: hiçbiri göçten hemen sonra "eski" görünmez.
UPDATE `post_translations` SET `content_updated_at` = (SELECT COALESCE(`posts`.`content_updated_at`, `posts`.`updated_at`) FROM `posts` WHERE `posts`.`id` = `post_translations`.`post_id`);
