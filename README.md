# Secure Library

Telegram Mini App for private, permission-controlled document viewing.

## Current functionality

- Telegram Mini App signature and freshness validation on every protected API request.
- Default-deny user access, Super Admin bootstrap via SUPER_ADMIN_IDS.
- Super Admin can activate/block users; Admin and Super Admin can upload, publish/hide, delete and grant/revoke file access.
- Private host-mounted storage outside the public web root; no public storage URLs.
- Upload extension and file-signature checks followed by fail-closed ClamAV malware scanning before storage.
- Office formats are converted to PDF by a separate non-root, resource-limited LibreOffice worker on an internal network. The worker receives only the file bytes and has no mount of private storage or database.
- PDF.js reader, image/audio/video preview, and HTTP byte-range support.
- Short-lived HMAC-signed, file-scoped HttpOnly media cookies; every media request checks current account and file permissions.
- Audit event records for administrative actions.
- Docker Compose deployment with PostgreSQL, ClamAV, isolated converter, API, bot, web app and automatic HTTPS via Caddy.
- Backup and isolated restore-verification scripts.

> Important: browser-based viewing cannot prevent screenshots, screen recording, photographing the screen, or a determined user saving streamed bytes. The app removes ordinary download controls; it is not DRM.

## Stack

React + Vite + TypeScript, Fastify, PostgreSQL + Prisma, grammY, PDF.js, Docker Compose, Caddy, ClamAV and LibreOffice in a separate worker.

## Local development

1. Install Node.js 22+ and PostgreSQL.
2. Copy .env.example to .env and set all required secrets.
3. Run npm install.
4. Run npm --workspace apps/api run db:generate and npm --workspace apps/api run db:migrate.
5. Start API, web app and bot using npm run dev:api, npm run dev:web and npm run dev:bot.
6. Local uploads require a reachable ClamAV service; Office preview requires the isolated converter service. The production Compose stack starts both.

## Production deployment

Follow docs/DEPLOYMENT.md. The production stack expects an encrypted persistent volume mounted at the paths configured by DATABASE_STORAGE_PATH and PRIVATE_STORAGE_PATH. It includes PostgreSQL, ClamAV, the isolated converter, API, Telegram bot, Mini App and Caddy HTTPS.

1. Use a Linux host with Docker Engine and Docker Compose plugin.
2. Attach/mount persistent storage and prepare its ownership for the container UIDs.
3. Create .env from .env.example; use unique strong secrets.
4. Change the GitHub repository visibility to Private before real documents are stored.
5. Run docker compose --env-file .env -f infra/docker-compose.yml config.
6. Run docker compose --env-file .env -f infra/docker-compose.yml up -d --build.
7. Verify /health and /health/ready, then configure the Telegram Mini App URL.
8. Test the EICAR antivirus test file, file grants/revocations, all supported preview types, backups and restore verification before production use.

## Security and operational limits

- ClamAV scanner errors fail closed: an upload is not stored unless scanning returns clean.
- The ClamAV container needs substantial memory; reserve about 4 GiB for it. See docs/DEPLOYMENT.md before choosing a small VM.
- The converter has no mount of the private file volume and no external network route, but it still processes untrusted Office documents. Keep it patched and monitor resource usage.
- Oracle Cloud Block Volumes are encrypted at rest by default. Application-level file encryption is not implemented; for other hosting providers, use encrypted disks/volumes and encrypted off-site backups.
- Configure host firewall, SSH key-only access, OS security updates, monitoring and off-site encrypted backups.
- A free VM does not provide an uptime guarantee. Size the host based on concurrent viewers, conversion load and upload sizes.
- CI success is not a penetration test or a substitute for live EICAR, authorization, preview and restore acceptance tests.

## API

- GET /health, GET /health/ready
- GET /api/me, GET /api/files
- GET /api/files/:id/ticket, GET /api/media/:id (15-minute signed ticket; supports byte ranges)
- GET /api/files/:id/stream (authenticated fallback)
- POST /api/admin/files, PATCH /api/admin/files/:id, DELETE /api/admin/files/:id
- GET /api/admin/files, GET /api/admin/users, GET /api/admin/audit
- POST /api/admin/users/allow, POST /api/admin/users/:telegramId/revoke
- POST /api/admin/files/:fileId/grant/:telegramId, DELETE /api/admin/files/:fileId/grant/:telegramId

Protected API requests require Authorization: tma <Telegram.WebApp.initData>. Run bash infra/backup.sh for backups and bash infra/verify-backup.sh <timestamp> to restore-test a backup pair.
