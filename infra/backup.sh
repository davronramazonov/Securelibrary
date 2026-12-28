#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"
set -a
source .env
set +a

BACKUP_DIR="${BACKUP_DIR:-$ROOT_DIR/backups}"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR"

docker compose --env-file .env -f infra/docker-compose.yml exec -T db \
  pg_dump -Fc -U "$POSTGRES_USER" "$POSTGRES_DB" > "$BACKUP_DIR/database-$STAMP.dump"

docker compose --env-file .env -f infra/docker-compose.yml exec -T api \
  tar --exclude=.preview-cache -czf - -C /app/storage . > "$BACKUP_DIR/private-files-$STAMP.tar.gz"

chmod 600 "$BACKUP_DIR"/*

if [[ -n "${BACKUP_GPG_RECIPIENT:-}" ]]; then
  command -v gpg >/dev/null || { echo "gpg is required for encrypted backups" >&2; exit 1; }
  for file in "$BACKUP_DIR"/*-"$STAMP".*; do
    gpg --batch --yes --encrypt --recipient "$BACKUP_GPG_RECIPIENT" --output "$file.gpg" "$file"
    rm -f "$file"
  done
else
  echo "WARNING: local backups are not encrypted; encrypt before off-site transfer." >&2
fi

find "$BACKUP_DIR" -type f -mtime +"${BACKUP_RETENTION_DAYS:-14}" -delete
echo "Backup completed: $BACKUP_DIR ($STAMP)"
