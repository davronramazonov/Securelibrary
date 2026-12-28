# Self-hosted deployment (Oracle Cloud VM target)

This stack uses Docker Compose, PostgreSQL, private persistent file storage, Fastify API, Telegram bot, React Mini App, Caddy HTTPS and LibreOffice preview conversion.

## Before deployment

1. Use a Linux VM with Docker Engine and the Docker Compose plugin.
2. Point an A record for the chosen domain to the VM public IP.
3. Allow inbound TCP 80 and 443; restrict SSH (22) to trusted IP addresses.
4. In GitHub, change this repository to **Private** before production use.
5. Create the Telegram bot with BotFather and configure its Mini App URL after HTTPS is online.

## Configure secrets

On the server, clone the repository and create a private environment file:

```sh
cp .env.example .env
chmod 600 .env
openssl rand -hex 24
openssl rand -hex 32
```

Use the first generated value for `POSTGRES_PASSWORD` and the second for `STREAM_TOKEN_SECRET`. Fill these values in `.env`:

- `APP_DOMAIN=library.example.com` (hostname only, no scheme)
- `WEB_APP_URL=https://library.example.com` (exact HTTPS origin)
- `VITE_API_URL=` (leave blank for same-origin API routing)
- `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD`
- `BOT_TOKEN` (BotFather token)
- `STREAM_TOKEN_SECRET` (at least 32 random characters)
- `SUPER_ADMIN_IDS` (numeric Telegram ID; multiple IDs separated by commas)
- `MAX_UPLOAD_MB` (default 100)

Keep the database password alphanumeric when using the provided Compose URL template. Never commit `.env`, backups, or uploaded files.

## Launch

From the repository root:

```sh
docker compose --env-file .env -f infra/docker-compose.yml up -d --build
docker compose --env-file .env -f infra/docker-compose.yml ps
docker compose --env-file .env -f infra/docker-compose.yml logs --tail=100 api
```

The API container runs `prisma migrate deploy` before starting. Caddy obtains and renews TLS certificates automatically after DNS and firewall are correct.

Verify `https://library.example.com/health` and `https://library.example.com/health/ready`. Then set the Telegram Mini App URL to the same HTTPS address and open the bot. The first request from an ID listed in `SUPER_ADMIN_IDS` bootstraps that account as Super Admin.

## Backups

Run a backup manually:

```sh
bash infra/backup.sh
```

The script saves a PostgreSQL dump and private file volume under `backups/` with restrictive file permissions. To encrypt locally, install GPG, import the recipient public key and set `BACKUP_GPG_RECIPIENT` in `.env`; the script then encrypts and deletes the plaintext copies. Without that setting, local backups are **not encrypted**. Copy encrypted backups off-server and test restoration regularly.

## Important security limits

The app uses default-deny access, validated Telegram initData, per-file grants, private storage, signed short-lived media tickets, range streaming, file-signature checks and audit events. Office documents are converted by LibreOffice running as an unprivileged user in the API container.

Malware scanning and a separately isolated Office conversion worker are not yet integrated. Do not treat arbitrary untrusted Office files as production-safe until those controls, resource limits, restore tests and an independent security review are completed. Inline preview is not DRM: screenshots and screen recording cannot be fully prevented.
