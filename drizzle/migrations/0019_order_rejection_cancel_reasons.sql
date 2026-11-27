ALTER TABLE `door_orders` ADD `rejection_reason` text;--> statement-breakpoint
ALTER TABLE `door_orders` ADD `rejected_at` bigint;--> statement-breakpoint
ALTER TABLE `door_orders` ADD `rejected_by_staff_user_id` int;--> statement-breakpoint
ALTER TABLE `door_orders` ADD `cancel_reason` text;--> statement-breakpoint
ALTER TABLE `door_orders` ADD CONSTRAINT `door_orders_rejected_by_staff_user_id_staff_users_id_fk` FOREIGN KEY (`rejected_by_staff_user_id`) REFERENCES `staff_users`(`id`) ON DELETE restrict ON UPDATE no action;