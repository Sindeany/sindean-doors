#!/bin/sh
set -e

# ==============================================================================
# SINDEAN Doors ERP — MySQL 8 Automated Container Initialization (Hardened)
# Executed automatically by MySQL entrypoint on first volume initialization
# ==============================================================================

echo "==> [MYSQL-INIT] Starting Sindean staging database provisioning..."

# 1. Validation guard: Reject empty, placeholder, or insecure default passwords
for var in APP_DB_PASSWORD MIGRATION_DB_PASSWORD; do
  val=$(eval echo "\$$var")
  if [ -z "$val" ]; then
    echo "❌ [MYSQL-INIT] FATAL ERROR: $var is empty! A secure password is required." >&2
    exit 1
  fi
  case "$val" in
    CHANGE_*|*pass_2026*|password|admin|123456)
      echo "❌ [MYSQL-INIT] FATAL ERROR: $var contains an insecure placeholder or default value! Please provide a strong unique password." >&2
      exit 1
      ;;
  esac
  if [ ${#val} -lt 8 ]; then
    echo "❌ [MYSQL-INIT] FATAL ERROR: $var must be at least 8 characters long." >&2
    exit 1
  fi
done

# 2. Safe SQL string escaping function (escapes backslashes and single quotes)
# This prevents password contents from altering SQL syntax or causing syntax errors
escape_sql() {
  printf '%s' "$1" | sed -e 's/\\/\\\\/g' -e "s/'/\\\'/g"
}

SAFE_APP_PASS=$(escape_sql "$APP_DB_PASSWORD")
SAFE_MIG_PASS=$(escape_sql "$MIGRATION_DB_PASSWORD")

DB_NAME="${MYSQL_DATABASE:-sindian_doors_staging}"
APP_USER="${APP_DB_USER:-sindian_app}"
MIGRATION_USER="${MIGRATION_DB_USER:-sindian_migrator}"

echo "==> [MYSQL-INIT] Provisioning database '${DB_NAME}' with accounts '${APP_USER}' and '${MIGRATION_USER}'..."

# 3. Use MYSQL_PWD to prevent root password exposure in process list and logs
export MYSQL_PWD="$MYSQL_ROOT_PASSWORD"

mysql -u root <<-EOSQL
  CREATE DATABASE IF NOT EXISTS \`${DB_NAME}\`
    CHARACTER SET utf8mb4
    COLLATE utf8mb4_unicode_ci;

  SET GLOBAL log_bin_trust_function_creators = 1;

  CREATE USER IF NOT EXISTS '${MIGRATION_USER}'@'%' IDENTIFIED BY '${SAFE_MIG_PASS}';
  GRANT ALL PRIVILEGES ON \`${DB_NAME}\`.* TO '${MIGRATION_USER}'@'%';

  CREATE USER IF NOT EXISTS '${APP_USER}'@'%' IDENTIFIED BY '${SAFE_APP_PASS}';
  GRANT SELECT, INSERT, UPDATE, DELETE ON \`${DB_NAME}\`.* TO '${APP_USER}'@'%';

  FLUSH PRIVILEGES;
EOSQL

unset MYSQL_PWD
echo "✅ [MYSQL-INIT] Staging database and segregated accounts successfully provisioned."
