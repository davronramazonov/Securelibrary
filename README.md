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

## Important deployment notes

- Change the repository visibility to **Private** in GitHub Settings. This source repository is currently public.
- Use HTTPS for the Mini App and API.
- Keep bot tokens and database credentials only in environment variables/secrets.
- Configure a reverse proxy and private persistent storage. Never expose the storage directory as static content.
