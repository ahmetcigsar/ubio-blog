CREATE TABLE `web_vitals` (
	`day` text NOT NULL,
	`metric` text NOT NULL,
	`device` text NOT NULL,
	`bucket` integer NOT NULL,
	`n` integer DEFAULT 0 NOT NULL,
	PRIMARY KEY(`day`, `metric`, `device`, `bucket`)
);
