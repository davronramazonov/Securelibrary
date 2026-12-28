#!/usr/bin/env bash
set -Eeuo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"
COMPOSE=(docker compose -f infra/docker-compose.yml)
if [[ -f .env ]]; then COMPOSE=(docker compose --env-file .env -f infra/docker-compose.yml); fi
"${COMPOSE[@]}" exec -T clamav sh -s <<'SH'
set -eu
printf '%s' 'X5O!P%@AP[4\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*' > /tmp/securelibrary-eicar-test.com
set +e
clamdscan /tmp/securelibrary-eicar-test.com
status=$?
set -e
rm -f /tmp/securelibrary-eicar-test.com
if [ "$status" -ne 1 ]; then
  echo "FAIL: ClamAV did not identify the EICAR test file." >&2
  exit 1
fi
echo "PASS: ClamAV detected the EICAR test signature."
SH
