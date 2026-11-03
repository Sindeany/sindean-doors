#!/bin/sh
set -e

# ==============================================================================
# SINDEAN Doors ERP — Safe Backup Restore & Verification Drill Script
# Restores to a dedicated test database to verify backup integrity without risk
# ==============================================================================

BACKUP_FILE="$1"
VERIFY_DB="${2:-sindian_doors_restore_verify}"
DB_HOST="${DB_HOST:-db}"
DB_USER="${DB_USER:-root}"

if [ -z "$BACKUP_FILE" ]; then
  echo "Usage: $0 <path-to-backup.sql.gz> [verify_db_name]"
  exit 1
fi

if [ ! -f "$BACKUP_FILE" ]; then
  echo "❌ [RESTORE] Error: Backup file not found at $BACKUP_FILE"
  exit 1
fi

if [ "$VERIFY_DB" = "sindian_doors_staging" ] || [ "$VERIFY_DB" = "sindian_doors" ]; then
  echo "❌ [RESTORE] Refusing to restore drill over active database '$VERIFY_DB'!"
  echo "    Specify an isolated verification database (e.g. sindian_doors_restore_verify)."
  exit 1
fi

echo "==> [RESTORE] Preparing verification database '${VERIFY_DB}' on '${DB_HOST}'..."

mysql -h "$DB_HOST" -u "$DB_USER" ${DB_PASSWORD:+-p"$DB_PASSWORD"} -e "
  DROP DATABASE IF EXISTS \`${VERIFY_DB}\`;
  CREATE DATABASE \`${VERIFY_DB}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
"

echo "==> [RESTORE] Streaming backup into '${VERIFY_DB}'..."
# Adjust database name in dump stream to point to verification database
zcat "$BACKUP_FILE" | sed "s/\`sindian_doors_staging\`/\`${VERIFY_DB}\`/g" | mysql -h "$DB_HOST" -u "$DB_USER" ${DB_PASSWORD:+-p"$DB_PASSWORD"} "$VERIFY_DB"

echo "==> [RESTORE] Verifying restoration integrity..."
mysql -h "$DB_HOST" -u "$DB_USER" ${DB_PASSWORD:+-p"$DB_PASSWORD"} "$VERIFY_DB" -e "
  SELECT 'Tables Count' as metric, COUNT(*) as count FROM information_schema.tables WHERE table_schema = '${VERIFY_DB}';
  SELECT 'Triggers Count' as metric, COUNT(*) as count FROM information_schema.triggers WHERE trigger_schema = '${VERIFY_DB}';
  SELECT trigger_name, definer FROM information_schema.triggers WHERE trigger_schema = '${VERIFY_DB}';
"

echo "✅ [RESTORE] Restore verification drill completed successfully on database '${VERIFY_DB}'."
