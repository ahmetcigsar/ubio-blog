ALTER TABLE `sessions` ADD `last_seen_at` integer;--> statement-breakpoint
ALTER TABLE `sessions` ADD `verified_at` integer;--> statement-breakpoint
-- Mevcut oturumlar göçle birlikte boşta sayılıp kapanmasın: son görülme göç anına ayarlanır.
UPDATE `sessions` SET `last_seen_at` = unixepoch();