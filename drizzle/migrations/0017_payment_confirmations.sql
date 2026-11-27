CREATE TABLE `order_payment_confirmations` (
	`id` int AUTO_INCREMENT NOT NULL,
	`payment_id` int NOT NULL,
	`door_order_id` int NOT NULL,
	`confirmed_by_staff_user_id` int NOT NULL,
	`confirmed_at` bigint NOT NULL,
	`note` varchar(500),
	`created_at` bigint NOT NULL,
	CONSTRAINT `order_payment_confirmations_id` PRIMARY KEY(`id`),
	CONSTRAINT `order_payment_confirmations_payment_uq` UNIQUE(`payment_id`)
);
--> statement-breakpoint
ALTER TABLE `door_orders` ADD `contract_total_minor` bigint;--> statement-breakpoint
ALTER TABLE `order_payment_confirmations` ADD CONSTRAINT `opc_payment_fk` FOREIGN KEY (`payment_id`) REFERENCES `order_payments`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `order_payment_confirmations` ADD CONSTRAINT `opc_door_order_fk` FOREIGN KEY (`door_order_id`) REFERENCES `door_orders`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `order_payment_confirmations` ADD CONSTRAINT `opc_confirmed_by_fk` FOREIGN KEY (`confirmed_by_staff_user_id`) REFERENCES `staff_users`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `order_payment_confirmations_door_order_idx` ON `order_payment_confirmations` (`door_order_id`);--> statement-breakpoint
-- Every payment recorded before phase 2 was recorded as a confirmed payment. Carry that over so
-- release eligibility of existing orders does not change. The recorder is the confirmer of record.
INSERT INTO `order_payment_confirmations` (`payment_id`, `door_order_id`, `confirmed_by_staff_user_id`, `confirmed_at`, `note`, `created_at`)
SELECT p.`id`, p.`door_order_id`, p.`recorded_by_staff_user_id`, p.`created_at`, 'ترحيل المرحلة 2: دفعة مسجلة كمؤكدة قبل إضافة تأكيد الإدارة', p.`created_at`
FROM `order_payments` p
LEFT JOIN `order_payment_confirmations` c ON c.`payment_id` = p.`id`
WHERE c.`id` IS NULL;
--> statement-breakpoint
CREATE TRIGGER `order_payment_confirmations_append_only_update`
BEFORE UPDATE ON `order_payment_confirmations`
FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000'
    SET MESSAGE_TEXT = 'Payment confirmations are append-only';
END
--> statement-breakpoint
CREATE TRIGGER `order_payment_confirmations_append_only_delete`
BEFORE DELETE ON `order_payment_confirmations`
FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000'
    SET MESSAGE_TEXT = 'Payment confirmations are append-only';
END
