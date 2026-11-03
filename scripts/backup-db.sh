#!/bin/sh
set -e

# ==============================================================================
# SINDEAN Doors ERP — Automated MySQL Backup Script
# ==============================================================================

BACKUP_DIR="${BACKUP_DIR:-/backups/mysql}"
DB_NAME="${DB_NAME:-sindian_doors_staging}"
DB_HOST="${DB_HOST:-db}"
DB_USER="${DB_USER:-root}"
# DB_PASSWORD should be provided via environment variable MYSQL_PWD or DB_PASSWORD

TIMESTAMP=$(date +"%Y%m%d_%H%M%S")
FILENAME="${BACKUP_DIR}/${DB_NAME}_${TIMESTAMP}.sql.gz"

mkdir -p "$BACKUP_DIR"

echo "==> [BACKUP] Starting backup of database '${DB_NAME}' from host '${DB_HOST}'..."

# Flags explanation:
# --single-transaction: Consistent InnoDB snapshot without locking tables
# --routines: Include stored procedures and functions
# --triggers: Include all 9 business triggers
# --events: Include MySQL events
# --hex-blob: Safe dump of binary data
# --quick: Stream rows directly without buffering entire table in memory
mysqldump \
  -h "$DB_HOST" \
  -u "$DB_USER" \
  ${DB_PASSWORD:+-p"$DB_PASSWORD"} \
  --single-transaction \
  --routines \
  --triggers \
  --events \
  --hex-blob \
  --set-gtid-purged=OFF \
  --databases "$DB_NAME" | gzip > "$FILENAME"

# Verify gzip integrity
gzip -t "$FILENAME"

FILESIZE=$(du -h "$FILENAME" | cut -f1)
echo "✅ [BACKUP] Backup completed successfully: $FILENAME ($FILESIZE)"

# Optional: Retention policy (Keep last 14 days locally)
find "$BACKUP_DIR" -name "${DB_NAME}_*.sql.gz" -type f -mtime +14 -delete
echo "==> [BACKUP] Local retention cleanup applied (older than 14 days purged)."

# Note for off-site backup:
# Upload $FILENAME to remote S3/R2 storage via rclone or aws-cli:
# aws s3 cp "$FILENAME" "s3://sindean-backups/staging/$FILENAME"
