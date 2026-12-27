#!/usr/bin/env bash
set -euo pipefail

# Free-tier PostgreSQL backup export script (Neon / Supabase / local)
# Usage: DATABASE_URL_DIRECT="postgresql://..." ./infra/scripts/backup_export.sh

: "${DATABASE_URL_DIRECT:?DATABASE_URL_DIRECT must be set}"

BACKUP_DIR="${BACKUP_DIR:-./backups}"
TIMESTAMP="$(date -u +%Y%m%dT%H%M%SZ)"
OUT_FILE="${BACKUP_DIR}/cricops_backup_${TIMESTAMP}.sql.gz"

mkdir -p "${BACKUP_DIR}"
echo "Exporting database backup to ${OUT_FILE}..."
pg_dump "${DATABASE_URL_DIRECT}" --no-owner --no-privileges | gzip > "${OUT_FILE}"
echo "Backup complete: $(du -h "${OUT_FILE}" | cut -f1)"
