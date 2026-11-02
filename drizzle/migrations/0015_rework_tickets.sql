CREATE TABLE `rework_tickets` (
	`id` int AUTO_INCREMENT NOT NULL,
	`ticket_number` varchar(64) NOT NULL,
	`order_id` int NOT NULL,
	`work_order_id` int NOT NULL,
	`qc_inspection_id` int NOT NULL,
	`order_door_id` int,
	`responsible_team` enum('laminating','cutting','auto_line','frame_architrave','packing') NOT NULL,
	`defect_type` varchar(100) NOT NULL,
	`defect_description` text NOT NULL,
	`status` enum('assigned','in_progress','completed','verified','cancelled') NOT NULL DEFAULT 'assigned',
	`assigned_by_staff_user_id` int NOT NULL,
	`assigned_at` bigint NOT NULL,
	`started_at` bigint,
	`completed_at` bigint,
	`resolution_notes` text,
	`verified_at` bigint,
	`verified_by_staff_user_id` int,
	`verification_qc_inspection_id` int,
	`created_at` bigint NOT NULL,
	`updated_at` bigint NOT NULL,
	CONSTRAINT `rework_tickets_id` PRIMARY KEY(`id`),
	CONSTRAINT `rework_tickets_ticket_number_uq` UNIQUE(`ticket_number`)
);
--> statement-breakpoint
CREATE INDEX `rework_tickets_order_id_idx` ON `rework_tickets` (`order_id`);
--> statement-breakpoint
CREATE INDEX `rework_tickets_work_order_id_idx` ON `rework_tickets` (`work_order_id`);
--> statement-breakpoint
CREATE INDEX `rework_tickets_qc_inspection_id_idx` ON `rework_tickets` (`qc_inspection_id`);
--> statement-breakpoint
CREATE INDEX `rework_tickets_order_door_id_idx` ON `rework_tickets` (`order_door_id`);
--> statement-breakpoint
CREATE INDEX `rework_tickets_responsible_team_idx` ON `rework_tickets` (`responsible_team`);
--> statement-breakpoint
CREATE INDEX `rework_tickets_status_idx` ON `rework_tickets` (`status`);
--> statement-breakpoint
ALTER TABLE `rework_tickets` ADD CONSTRAINT `rwk_order_fk` FOREIGN KEY (`order_id`) REFERENCES `door_orders`(`id`) ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE `rework_tickets` ADD CONSTRAINT `rwk_work_order_fk` FOREIGN KEY (`work_order_id`) REFERENCES `work_orders`(`id`) ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE `rework_tickets` ADD CONSTRAINT `rwk_qc_inspection_fk` FOREIGN KEY (`qc_inspection_id`) REFERENCES `qc_inspections`(`id`) ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE `rework_tickets` ADD CONSTRAINT `rwk_order_door_fk` FOREIGN KEY (`order_door_id`) REFERENCES `order_doors`(`id`) ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE `rework_tickets` ADD CONSTRAINT `rwk_assigned_by_fk` FOREIGN KEY (`assigned_by_staff_user_id`) REFERENCES `staff_users`(`id`) ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE `rework_tickets` ADD CONSTRAINT `rwk_verified_by_fk` FOREIGN KEY (`verified_by_staff_user_id`) REFERENCES `staff_users`(`id`) ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE `rework_tickets` ADD CONSTRAINT `rwk_verification_qc_fk` FOREIGN KEY (`verification_qc_inspection_id`) REFERENCES `qc_inspections`(`id`) ON DELETE restrict ON UPDATE no action;
