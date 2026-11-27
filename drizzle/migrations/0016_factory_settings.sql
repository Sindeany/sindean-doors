CREATE TABLE `factory_settings` (
	`id` int NOT NULL,
	`production_material_gate` enum('block','warn','off') NOT NULL DEFAULT 'warn',
	`team_sequence` enum('strict','flexible','free') NOT NULL DEFAULT 'flexible',
	`approval_advance_gate` enum('block','warn') NOT NULL DEFAULT 'warn',
	`release_before_full_payment` enum('forbidden','admin_with_reason') NOT NULL DEFAULT 'admin_with_reason',
	`sales_person_visibility` enum('own','all') NOT NULL DEFAULT 'own',
	`updated_at` bigint NOT NULL,
	`updated_by_staff_user_id` int,
	CONSTRAINT `factory_settings_id` PRIMARY KEY(`id`),
	CONSTRAINT `factory_settings_single_row_ck` CHECK(`id` = 1)
);
--> statement-breakpoint
ALTER TABLE `factory_settings` ADD CONSTRAINT `fs_updated_by_fk` FOREIGN KEY (`updated_by_staff_user_id`) REFERENCES `staff_users`(`id`) ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
INSERT INTO `factory_settings` (`id`, `production_material_gate`, `team_sequence`, `approval_advance_gate`, `release_before_full_payment`, `sales_person_visibility`, `updated_at`, `updated_by_staff_user_id`)
VALUES (1, 'warn', 'flexible', 'warn', 'admin_with_reason', 'own', UNIX_TIMESTAMP() * 1000, NULL)
ON DUPLICATE KEY UPDATE `id` = `id`;
