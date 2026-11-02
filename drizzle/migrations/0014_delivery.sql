CREATE TABLE `deliveries` (
	`id` int AUTO_INCREMENT NOT NULL,
	`door_order_id` int NOT NULL,
	`commercial_release_id` int NOT NULL,
	`delivery_number` varchar(64) NOT NULL,
	`delivery_type` enum('partial','final') NOT NULL DEFAULT 'partial',
	`status` enum('completed','cancelled') NOT NULL DEFAULT 'completed',
	`delivered_doors_count` int NOT NULL,
	`recipient_name` varchar(255) NOT NULL,
	`recipient_phone` varchar(50) NOT NULL,
	`recipient_type` varchar(50) NOT NULL DEFAULT 'customer',
	`proof_of_delivery_type` varchar(50) NOT NULL DEFAULT 'signature',
	`proof_of_delivery_ref` varchar(255),
	`delivered_by_staff_user_id` int NOT NULL,
	`delivered_at` bigint NOT NULL,
	`notes` text,
	`idempotency_key` varchar(64) NOT NULL,
	`created_at` bigint NOT NULL,
	`updated_at` bigint NOT NULL,
	CONSTRAINT `deliveries_id` PRIMARY KEY(`id`),
	CONSTRAINT `deliveries_delivery_number_uq` UNIQUE(`delivery_number`),
	CONSTRAINT `deliveries_idempotency_uq` UNIQUE(`idempotency_key`)
);
--> statement-breakpoint
CREATE INDEX `deliveries_door_order_id_idx` ON `deliveries` (`door_order_id`);
--> statement-breakpoint
CREATE INDEX `deliveries_commercial_release_id_idx` ON `deliveries` (`commercial_release_id`);
--> statement-breakpoint
ALTER TABLE `deliveries` ADD CONSTRAINT `del_door_order_fk` FOREIGN KEY (`door_order_id`) REFERENCES `door_orders`(`id`) ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE `deliveries` ADD CONSTRAINT `del_commercial_release_fk` FOREIGN KEY (`commercial_release_id`) REFERENCES `commercial_releases`(`id`) ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE `deliveries` ADD CONSTRAINT `del_delivered_by_fk` FOREIGN KEY (`delivered_by_staff_user_id`) REFERENCES `staff_users`(`id`) ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
CREATE TABLE `delivery_doors` (
	`id` int AUTO_INCREMENT NOT NULL,
	`delivery_id` int NOT NULL,
	`door_order_id` int NOT NULL,
	`order_door_id` int NOT NULL,
	`door_number` int NOT NULL,
	`door_code` varchar(64) NOT NULL,
	`delivered_at` bigint NOT NULL,
	`created_at` bigint NOT NULL,
	CONSTRAINT `delivery_doors_id` PRIMARY KEY(`id`),
	CONSTRAINT `delivery_doors_order_door_id_uq` UNIQUE(`order_door_id`)
);
--> statement-breakpoint
CREATE INDEX `delivery_doors_delivery_id_idx` ON `delivery_doors` (`delivery_id`);
--> statement-breakpoint
CREATE INDEX `delivery_doors_door_order_id_idx` ON `delivery_doors` (`door_order_id`);
--> statement-breakpoint
ALTER TABLE `delivery_doors` ADD CONSTRAINT `dd_delivery_fk` FOREIGN KEY (`delivery_id`) REFERENCES `deliveries`(`id`) ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE `delivery_doors` ADD CONSTRAINT `dd_door_order_fk` FOREIGN KEY (`door_order_id`) REFERENCES `door_orders`(`id`) ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE `delivery_doors` ADD CONSTRAINT `dd_order_door_fk` FOREIGN KEY (`order_door_id`) REFERENCES `order_doors`(`id`) ON DELETE restrict ON UPDATE no action;
