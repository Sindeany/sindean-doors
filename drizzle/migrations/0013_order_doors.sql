CREATE TABLE `order_doors` (
	`id` int AUTO_INCREMENT NOT NULL,
	`order_id` int NOT NULL,
	`door_number` int NOT NULL,
	`door_code` varchar(64) NOT NULL,
	`model` varchar(100) NOT NULL,
	`width` int NOT NULL,
	`height` int NOT NULL,
	`direction` enum('right','left','universal','none') NOT NULL DEFAULT 'none',
	`door_color` varchar(100),
	`frame_color` varchar(100),
	`frame_type` varchar(100),
	`edge_type` varchar(50),
	`lock_type` varchar(100),
	`hinge_type` varchar(100),
	`location` varchar(255),
	`special_reqs` text,
	`created_at` bigint NOT NULL,
	`updated_at` bigint NOT NULL,
	CONSTRAINT `order_doors_id` PRIMARY KEY(`id`),
	CONSTRAINT `order_doors_order_door_number_uq` UNIQUE(`order_id`,`door_number`),
	CONSTRAINT `order_doors_door_code_uq` UNIQUE(`door_code`)
);
--> statement-breakpoint
CREATE INDEX `order_doors_order_id_idx` ON `order_doors` (`order_id`);--> statement-breakpoint
ALTER TABLE `order_doors` ADD CONSTRAINT `od_order_fk` FOREIGN KEY (`order_id`) REFERENCES `door_orders`(`id`) ON DELETE restrict ON UPDATE no action;
