-- ==============================================================================
-- SINDEAN Doors ERP — Staging Database & Users Provisioning Script
-- Run this script once on the MySQL 8 container/server using the root account
-- ==============================================================================

-- 1. Create Staging Database with full UTF-8 Support
CREATE DATABASE IF NOT EXISTS `sindian_doors_staging`
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

-- 2. Essential for Trigger creation in MySQL 8 without requiring SUPER
SET GLOBAL log_bin_trust_function_creators = 1;

-- 3. Migration User (DDL + permanent DEFINER for all 9 business triggers)
-- Used by: node scripts/migrate.mjs
CREATE USER IF NOT EXISTS 'sindian_migrator'@'%' IDENTIFIED BY 'CHANGE_MIGRATOR_PASSWORD';
GRANT ALL PRIVILEGES ON `sindian_doors_staging`.* TO 'sindian_migrator'@'%';

-- 4. Application Runtime User (Strictly DML: SELECT, INSERT, UPDATE, DELETE)
-- Used by: node dist/index.js (daily ERP application operations)
-- Prohibited from: CREATE, ALTER, DROP, GRANT, SUPER
CREATE USER IF NOT EXISTS 'sindian_app'@'%' IDENTIFIED BY 'CHANGE_APP_PASSWORD';
GRANT SELECT, INSERT, UPDATE, DELETE ON `sindian_doors_staging`.* TO 'sindian_app'@'%';

FLUSH PRIVILEGES;

-- 5. Verification Queries (Read-only confirmation)
SELECT user, host FROM mysql.user WHERE user IN ('sindian_migrator', 'sindian_app');
SHOW GRANTS FOR 'sindian_migrator'@'%';
SHOW GRANTS FOR 'sindian_app'@'%';
