#!/bin/sh
set -e

# ==============================================================================
# SINDEAN Doors ERP — MySQL 8 Automated Container Initialization
# Executed automatically by MySQL entrypoint on first volume initialization
# ==============================================================================

echo "==> [MYSQL-INIT] Starting Sindean staging database provisioning..."

# 1. Guard against unconfigured or default placeholder passwords
if [ -z "$APP_DB_PASSWORD" ] || [ "$APP_DB_PASSWORD" = "CHANGE_APP_PASSWORD" ]; then
  echo "❌ [MYSQL-INIT] FATAL ERROR: APP_DB_PASSWORD must be configured with a secure non-placeholder password!" >&2
  exit 1
fi

if [ -z "$MIGRATION_DB_PASSWORD" ] || [ "$MIGRATION_DB_PASSWORD" = "CHANGE_MIGRATOR_PASSWORD" ]; then
  echo "❌ [MYSQL-INIT] FATAL ERROR: MIGRATION_DB_PASSWORD must be configured with a secure non-placeholder password!" >&2
  exit 1
fi

DB_NAME="${MYSQL_DATABASE:-sindian_doors_staging}"
APP_USER="${APP_DB_USER:-sindian_app}"
MIGRATION_USER="${MIGRATION_DB_USER:-sindian_migrator}"

echo "==> [MYSQL-INIT] Initializing database '${DB_NAME}' with accounts '${APP_USER}' and '${MIGRATION_USER}'..."

mysql -u root -p"$MYSQL_ROOT_PASSWORD" <<-EOSQL
  CREATE DATABASE IF NOT EXISTS \`${DB_NAME}\`
    CHARACTER SET utf8mb4
    COLLATE utf8mb4_unicode_ci;

  SET GLOBAL log_bin_trust_function_creators = 1;

  CREATE USER IF NOT EXISTS '${MIGRATION_USER}'@'%' IDENTIFIED BY '${MIGRATION_DB_PASSWORD}';
  GRANT ALL PRIVILEGES ON \`${DB_NAME}\`.* TO '${MIGRATION_USER}'@'%';

  CREATE USER IF NOT EXISTS '${APP_USER}'@'%' IDENTIFIED BY '${APP_DB_PASSWORD}';
  GRANT SELECT, INSERT, UPDATE, DELETE ON \`${DB_NAME}\`.* TO '${APP_USER}'@'%';

  FLUSH PRIVILEGES;
EOSQL

echo "✅ [MYSQL-INIT] Staging database and accounts successfully created."
