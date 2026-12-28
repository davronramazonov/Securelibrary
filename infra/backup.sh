#!/usr/bin/env bash
set -Eeuo pipefail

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
  tar -czf - -C /app/storage . > "$BACKUP_DIR/private-files-$STAMP.tar.gz"

chmod 600 "$BACKUP_DIR"/*
echo "Backup completed: $BACKUP_DIR ($STAMP)"
