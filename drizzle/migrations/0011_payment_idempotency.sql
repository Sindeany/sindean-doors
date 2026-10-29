ALTER TABLE `order_payments` ADD `idempotency_key` varchar(64);--> statement-breakpoint
ALTER TABLE `order_payments` ADD CONSTRAINT `order_payments_idempotency_key_uq` UNIQUE(`idempotency_key`);
