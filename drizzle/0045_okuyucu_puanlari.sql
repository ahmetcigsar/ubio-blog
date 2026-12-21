-- Okuyucu puanları (Reviews modülü, isteğe bağlı): ziyaretçinin bir incelemeye verdiği puan ve IP adresinin anahtarlı özeti.
CREATE TABLE `review_votes` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`post_id` integer NOT NULL,
	`rating` integer NOT NULL,
	`voter` text,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`post_id`) REFERENCES `posts`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `review_vote_post_idx` ON `review_votes` (`post_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `review_vote_voter_idx` ON `review_votes` (`post_id`,`voter`);