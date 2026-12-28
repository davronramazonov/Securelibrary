# Secure Library

Telegram Mini App for private, permission-controlled document viewing.

## Security model

- **Default deny:** every Telegram user is denied until explicitly granted access.
- Telegram identity is taken only from validated Telegram Mini App `initData`; never trust a client-supplied Telegram ID.
- Super admins are bootstrapped with `SUPER_ADMIN_IDS`.
- Files are stored outside the public web root in private storage.
- The API checks the user's active status and per-file grant on every stream request.
- No public file URLs or download endpoint are provided.

> Streaming/preview reduces casual copying but cannot prevent screenshots, screen recording, or photographing a display. Do not promise copy-proof protection.

## Stack

- React + Vite + TypeScript Mini App
- Node.js + Fastify API
- PostgreSQL + Prisma
- Telegram Bot API (grammY)
- Private local storage in development; use private object storage in production.

## Setup

1. Install Node.js 20+ and PostgreSQL.
2. Copy `.env.example` to `.env` and set `DATABASE_URL`, `BOT_TOKEN`, `WEB_APP_URL`, and your numeric Telegram ID in `SUPER_ADMIN_IDS`.
3. Run `npm install`.
4. Run `npm run db:generate` then `npm run db:migrate`.
5. Run API, web app, and bot in separate terminals with `npm run dev:api`, `npm run dev:web`, and `npm run dev:bot`.

## Current starter scope

The repository establishes the secure architecture and authentication boundary. The document viewer, admin CRUD screens, upload/conversion pipeline for Office formats, production object storage, rate limiting, audit UI, and deployment configuration are subsequent implementation milestones. Until those are implemented and tested, do not put sensitive files into this system.


## API endpoints currently scaffolded

- `GET /health` — health check.
- `GET /api/me` — authenticated Telegram account and role.
- `GET /api/files` — published files visible to the current account.
- `POST /api/admin/users/allow` — Super Admin activates a Telegram ID; JSON: `{"telegramId":"123456789"}`.
- `POST /api/admin/users/:telegramId/revoke` — Super Admin blocks an account.
- `POST /api/admin/files/:fileId/grant/:telegramId` — Admin/Super Admin grants one published file.
- `DELETE /api/admin/files/:fileId/grant/:telegramId` — Admin/Super Admin removes one file grant.
- `GET /api/files/:id/stream` — authorization is checked, but currently returns `501 PREVIEW_NOT_CONFIGURED` until private storage and preview conversion are implemented.

All protected API calls require `Authorization: tma <Telegram.WebApp.initData>`. The API validates the Telegram signature and freshness window. Never send a Telegram ID as proof of identity.

## Next implementation milestones

1. Admin UI for allowlisting Telegram IDs and managing file grants.
2. Private upload/storage service and metadata validation.
3. Preview pipeline: Office documents to safe PDF/HTML previews; PDF.js for PDFs; image/audio/video streaming with HTTP range support.
4. Audit log viewer, rate limits, malware scanning, backups, and deployment hardening.

## Important deployment notes

- Change the repository visibility to **Private** in GitHub Settings. This source repository is currently public.
- Use HTTPS for the Mini App and API.
- Keep bot tokens and database credentials only in environment variables/secrets.
- Configure a reverse proxy and private persistent storage. Never expose the storage directory as static content.
