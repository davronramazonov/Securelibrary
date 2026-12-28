# Self-hosted deployment (Oracle Cloud Always Free target)

This deployment profile is designed for a Linux VM with Docker Engine and Docker Compose.

## Required DNS and secrets

Create an A record for the chosen domain pointing to the VM public IP. Open inbound TCP 80 and 443, and SSH only from trusted addresses.

Create a server-side `.env` file (never commit it) with:
- `APP_DOMAIN`
- `POSTGRES_DB`
- `POSTGRES_USER`
- `POSTGRES_PASSWORD` (long random value)
- `BOT_TOKEN`
- `WEB_APP_URL=https://your-domain.example`
- `VITE_API_URL=/`
- `SUPER_ADMIN_IDS` (comma-separated numeric Telegram IDs)
- `MAX_UPLOAD_MB`

## Launch

From the repository root:
```sh
docker compose --env-file .env -f infra/docker-compose.yml up -d --build
```

Apply Prisma migrations as a controlled release step:
```sh
docker compose --env-file .env -f infra/docker-compose.yml run --rm api npx prisma migrate deploy
```

Check service status:
```sh
docker compose --env-file .env -f infra/docker-compose.yml ps
docker compose --env-file .env -f infra/docker-compose.yml logs --tail=100 api
```

## Production warning

This repository's deployment topology is a self-hosting foundation, not a claim of completed production certification. Before storing real confidential files, complete the private upload and streaming implementation, file-signature validation, malware scanning, Office-to-preview conversion, admin UI, backup/restore tests, rate limiting, and an external security review. Oracle Always Free capacity and idle-instance policies can affect availability. Keep a separate encrypted backup.
