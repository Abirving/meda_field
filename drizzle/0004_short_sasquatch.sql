ALTER TABLE `fields` ADD `image_url` text;--> statement-breakpoint
ALTER TABLE `fields` ADD `listing_type` text DEFAULT 'claimed' NOT NULL;