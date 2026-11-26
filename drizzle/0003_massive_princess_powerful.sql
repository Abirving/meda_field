PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_users` (
	`id` text PRIMARY KEY NOT NULL,
	`space` text NOT NULL,
	`phone` text,
	`email` text,
	`password_hash` text,
	`name` text NOT NULL,
	`role` text NOT NULL,
	`national_id` text,
	`store_credit` integer DEFAULT 0 NOT NULL,
	`subcity` text,
	`woreda` text,
	`google_sub` text,
	`profile_completed` integer DEFAULT 0 NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`space`) REFERENCES `spaces`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
INSERT INTO `__new_users`("id", "space", "phone", "email", "password_hash", "name", "role", "national_id", "store_credit", "subcity", "woreda", "google_sub", "profile_completed", "status", "created_at") SELECT "id", "space", "phone", "email", "password_hash", "name", "role", "national_id", "store_credit", "subcity", "woreda", NULL, CASE WHEN "phone" IS NULL THEN 0 ELSE 1 END, "status", "created_at" FROM `users`;--> statement-breakpoint
DROP TABLE `users`;--> statement-breakpoint
ALTER TABLE `__new_users` RENAME TO `users`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE UNIQUE INDEX `users_phone_unique` ON `users` (`space`,`phone`);--> statement-breakpoint
CREATE UNIQUE INDEX `users_email_unique` ON `users` (`space`,`email`);--> statement-breakpoint
CREATE UNIQUE INDEX `users_national_unique` ON `users` (`space`,`national_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `users_google_unique` ON `users` (`space`,`google_sub`);
