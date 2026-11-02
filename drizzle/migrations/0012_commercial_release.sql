CREATE TABLE `commercial_releases` (
	`id` int AUTO_INCREMENT NOT NULL,
	`door_order_id` int NOT NULL,
	`released_by_staff_user_id` int NOT NULL,
	`released_at` bigint NOT NULL,
	`idempotency_key` varchar(64) NOT NULL,
	`notes` text,
	`accepted_total_minor` bigint NOT NULL,
	`paid_total_minor` bigint NOT NULL,
	`created_at` bigint NOT NULL,
	CONSTRAINT `commercial_releases_id` PRIMARY KEY(`id`),
	CONSTRAINT `commercial_releases_door_order_uq` UNIQUE(`door_order_id`),
	CONSTRAINT `commercial_releases_idempotency_uq` UNIQUE(`idempotency_key`)
);
--> statement-breakpoint
ALTER TABLE `commercial_releases` ADD CONSTRAINT `cr_door_order_fk` FOREIGN KEY (`door_order_id`) REFERENCES `door_orders`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `commercial_releases` ADD CONSTRAINT `cr_released_by_fk` FOREIGN KEY (`released_by_staff_user_id`) REFERENCES `staff_users`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `commercial_releases` ADD CONSTRAINT `commercial_releases_paid_ck` CHECK (`accepted_total_minor` > 0 AND `paid_total_minor` >= `accepted_total_minor`);
