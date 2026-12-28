# Secure Library

Telegram Mini App for private, permission-controlled document viewing.

## Current functionality

- Telegram Mini App signature and freshness validation on every protected API request.
- Default-deny user access, Super Admin bootstrap via `SUPER_ADMIN_IDS`.
- Super Admin can activate/block users; Admin and Super Admin can upload, publish/hide, delete and grant/revoke file access.
- Private disk storage outside the public web root; no public storage URLs.
- Authorized preview endpoint checks user status and file grants on every request.
- HTTP byte-range support for audio/video and PDF preview delivery.
- PDF, image, audio and video preview; Office formats are converted to PDF using LibreOffice in the API container.
- Audit event records for administrative actions.
- Docker Compose deployment with PostgreSQL, API, bot, web app and automatic HTTPS via Caddy.

> Important: browser-based viewing cannot prevent screenshots, screen recording, photographing the screen, or a determined user saving streamed bytes. The app removes ordinary download controls; it is not DRM.

## Stack

React + Vite + TypeScript, Fastify, PostgreSQL + Prisma, grammY, Docker Compose, Caddy and LibreOffice.

## Local development

1. Install Node.js 22+ and PostgreSQL.
2. Copy `.env.example` to `.env`.
3. Set `BOT_TOKEN`, `STREAM_TOKEN_SECRET` (at least 32 random characters), `WEB_APP_URL`, `APP_DOMAIN`, `SUPER_ADMIN_IDS`, `POSTGRES_DB`, `POSTGRES_USER` and `POSTGRES_PASSWORD`.
4. Run `npm install`.
5. Run `npm run db:generate` and `npm run db:migrate`.
6. Start the API, web app and bot using `npm run dev:api`, `npm run dev:web` and `npm run dev:bot`.

## Production deployment

1. Use a Linux host with Docker Engine and Docker Compose plugin.
2. Point a DNS A record for `APP_DOMAIN` to the server.
3. Create `.env` from `.env.example` and set strong unique database credentials, Telegram bot token, the public HTTPS URL and numeric Super Admin Telegram ID(s).
4. Change the repository visibility to **Private** in GitHub. The repository has previously been public; never commit secrets or private files.
5. Run `docker compose --env-file .env -f infra/docker-compose.yml up -d --build`.
6. Set the Telegram bot's Mini App URL to the HTTPS domain.
7. Verify `https://APP_DOMAIN/health` and `https://APP_DOMAIN/health/ready`.

## Security and operational limits

- Only validated Telegram initData is accepted; never trust a Telegram ID sent in a JSON body as identity proof.
- Files are not served by Nginx/Caddy as static content. API streams are private and authorization-checked.
- Storage and PostgreSQL use persistent Docker volumes. Back up both database and private file volume, and test restores before production use.
- Keep `.env`, database dumps, uploaded documents and backups out of Git.
- Set a conservative `MAX_UPLOAD_MB`; large Office documents can require additional memory and CPU during conversion.
- Malware scanning and a separately isolated Office conversion worker are not yet integrated. Do not treat arbitrary untrusted Office files as production-safe until those controls and resource limits are deployed.
- Configure host firewall, SSH key-only access, OS security updates, monitoring and off-site encrypted backups.
- A free VM does not provide an uptime guarantee. Size the host based on actual upload size, concurrent viewers and conversion load.

## API

- `GET /health`, `GET /health/ready`
- `GET /api/me`, `GET /api/files`
- `GET /api/files/:id/ticket`, `GET /api/media/:id` (15-minute signed ticket; supports byte ranges)
- `GET /api/files/:id/stream` (authenticated fallback)
- `POST /api/admin/files`, `PATCH /api/admin/files/:id`, `DELETE /api/admin/files/:id`
- `GET /api/admin/files`, `GET /api/admin/users`, `GET /api/admin/audit`
- `POST /api/admin/users/allow`, `POST /api/admin/users/:telegramId/revoke`
- `POST /api/admin/files/:fileId/grant/:telegramId`, `DELETE /api/admin/files/:fileId/grant/:telegramId`

Protected API requests require `Authorization: tma <Telegram.WebApp.initData>`. Media preview uses short-lived HMAC tickets in file-scoped HttpOnly cookies; the API checks account status and current file grants for every media request, including byte-range requests. Run `bash infra/backup.sh` periodically and copy backups off the server.
