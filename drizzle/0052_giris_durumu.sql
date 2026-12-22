CREATE TABLE `auth_state` (
	`key` text PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`value` text DEFAULT '' NOT NULL,
	`expires_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `auth_state_expires_idx` ON `auth_state` (`expires_at`);--> statement-breakpoint
ALTER TABLE `audit_log` ADD `new_device` integer DEFAULT false NOT NULL;