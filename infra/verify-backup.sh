#!/usr/bin/env bash
set -Eeuo pipefail

if [[ $# -ne 1 ]]; then
  echo "Usage: $0 <backup-timestamp, e.g. 20261228T220000Z>" >&2
  exit 2
fi

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BACKUP_DIR="${BACKUP_DIR:-$ROOT_DIR/backups}"
STAMP="$1"
TMP_DIR="$(mktemp -d)"
CONTAINER="securelibrary-restore-check-$$"
cleanup() {
  docker rm -f "$CONTAINER" >/dev/null 2>&1 || true
  rm -rf "$TMP_DIR"
}
trap cleanup EXIT

decrypt_if_needed() {
  local source="$1"
  local target="$2"
  if [[ "$source" == *.gpg ]]; then
    command -v gpg >/dev/null || { echo "Install GPG to verify encrypted backups." >&2; exit 1; }
    gpg --batch --decrypt --output "$target" "$source"
  else
    cp "$source" "$target"
  fi
}

DB_SOURCE="$BACKUP_DIR/database-$STAMP.dump"
FILES_SOURCE="$BACKUP_DIR/private-files-$STAMP.tar.gz"
[[ -f "$DB_SOURCE.gpg" ]] && DB_SOURCE="$DB_SOURCE.gpg"
[[ -f "$FILES_SOURCE.gpg" ]] && FILES_SOURCE="$FILES_SOURCE.gpg"
[[ -f "$DB_SOURCE" && -f "$FILES_SOURCE" ]] || { echo "Backup pair not found for $STAMP" >&2; exit 1; }

decrypt_if_needed "$DB_SOURCE" "$TMP_DIR/database.dump"
decrypt_if_needed "$FILES_SOURCE" "$TMP_DIR/private-files.tar.gz"

docker run -d --rm --network none --name "$CONTAINER" \
  -e POSTGRES_PASSWORD=restore-test -e POSTGRES_DB=restoretest postgres:16-alpine >/dev/null
for _ in $(seq 1 60); do
  if docker exec "$CONTAINER" pg_isready -U postgres -d restoretest >/dev/null 2>&1; then break; fi
  sleep 2
done
docker exec "$CONTAINER" pg_isready -U postgres -d restoretest >/dev/null
docker exec -i "$CONTAINER" pg_restore -U postgres -d restoretest --no-owner --no-privileges < "$TMP_DIR/database.dump"
docker exec "$CONTAINER" psql -U postgres -d restoretest -Atqc "SELECT 1" | grep -qx "1"

tar -tzf "$TMP_DIR/private-files.tar.gz" > "$TMP_DIR/file-list.txt"
if grep -Eq '(^/|(^|/)\.\.(/|$))' "$TMP_DIR/file-list.txt"; then
  echo "Backup archive contains unsafe paths." >&2
  exit 1
fi
mkdir "$TMP_DIR/restored-files"
tar -xzf "$TMP_DIR/private-files.tar.gz" --no-same-owner --no-same-permissions -C "$TMP_DIR/restored-files"

echo "PASS: PostgreSQL backup restored in a disposable isolated container."
echo "PASS: Private file archive passed path checks and extracted successfully."
echo "Restore test completed for $STAMP."
