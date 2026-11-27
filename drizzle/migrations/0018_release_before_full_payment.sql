ALTER TABLE `commercial_releases` DROP CONSTRAINT `commercial_releases_paid_ck`;--> statement-breakpoint
ALTER TABLE `commercial_releases` ADD `released_before_full_payment` boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `commercial_releases` ADD `override_reason` text;--> statement-breakpoint
ALTER TABLE `commercial_releases` ADD CONSTRAINT `commercial_releases_paid_ck` CHECK (`accepted_total_minor` > 0 AND (`paid_total_minor` >= `accepted_total_minor` OR (`released_before_full_payment` = 1 AND `override_reason` IS NOT NULL)));