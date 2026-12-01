CREATE TABLE `support_guest_rate` (
	`client` text PRIMARY KEY NOT NULL,
	`attempts` integer NOT NULL,
	`expires` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `support_guest_rate_expires` ON `support_guest_rate` (`expires`);