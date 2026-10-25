ALTER TABLE `door_orders` ADD `approved_bom_rule_set_id` int;--> statement-breakpoint
CREATE INDEX `door_orders_approved_bom_rule_set_idx` ON `door_orders` (`approved_bom_rule_set_id`);--> statement-breakpoint
ALTER TABLE `door_orders` ADD CONSTRAINT `door_orders_approved_bom_rule_set_id_bom_rule_sets_id_fk` FOREIGN KEY (`approved_bom_rule_set_id`) REFERENCES `bom_rule_sets`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE TRIGGER `door_orders_approved_bom_rule_set_immutable`
BEFORE UPDATE ON `door_orders`
FOR EACH ROW
BEGIN
  IF OLD.`approved_bom_rule_set_id` IS NOT NULL
     AND NOT (NEW.`approved_bom_rule_set_id` <=> OLD.`approved_bom_rule_set_id`) THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'Approved BOM rule set is immutable';
  END IF;
END
