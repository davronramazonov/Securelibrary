# Production deployment — Oracle Cloud VM

The production Compose stack contains PostgreSQL, the Fastify API, Telegram bot, React Mini App, Caddy HTTPS, a ClamAV antivirus service and a separate Office-to-PDF conversion worker.

## 1. Server and network

- Use an Ubuntu/Debian Linux VM with Docker Engine and the Docker Compose plugin.
- For this full stack, 12 GB RAM is recommended. ClamAV itself may use 3–4 GiB while loading or refreshing signatures, and the API, database and isolated converter also have memory limits.
- Attach a persistent OCI Block Volume for database and private documents. OCI encrypts Block Volumes, boot volumes and their backups at rest with AES-256 by default.
- Create an A record for your domain pointing to the VM public IP.
- Allow inbound TCP 80/443. Restrict SSH to your IP and use SSH keys. Do not expose PostgreSQL, ClamAV port 3310, or converter port 3100 to the public internet.
- Change this GitHub repository to PRIVATE before using real documents.

## 2. Prepare persistent storage

Mount the attached encrypted Block Volume at /srv/securelibrary, then create separate directories:

~~~sh
sudo mkdir -p /srv/securelibrary/database /srv/securelibrary/files
sudo chown root:root /srv/securelibrary
sudo chmod 755 /srv/securelibrary
sudo chown 70:70 /srv/securelibrary/database
sudo chmod 700 /srv/securelibrary/database
sudo chown 10001:10001 /srv/securelibrary/files
sudo chmod 700 /srv/securelibrary/files
~~~

The Compose file bind-mounts these directories into PostgreSQL and the API. Keep the volume mounted at the same path after reboot. Do not format a disk that contains data; identify the correct device and follow the OCI Block Volume attach/mount instructions first.

## 3. Configure secrets

Add a read-only GitHub deploy key for this server (or authenticate with GitHub CLI), then clone the private repository and create .env:

~~~sh
git clone https://github.com/davronramazonov/Securelibrary.git
cd Securelibrary
cp .env.example .env
chmod 600 .env
openssl rand -hex 24
openssl rand -hex 32
openssl rand -hex 32
~~~

Use the generated values for POSTGRES_PASSWORD, STREAM_TOKEN_SECRET and CONVERTER_SHARED_SECRET respectively. Set:

- APP_DOMAIN=library.example.com — hostname only.
- WEB_APP_URL=https://library.example.com — exact HTTPS origin.
- VITE_API_URL= — leave empty for same-origin API routing.
- DATABASE_STORAGE_PATH=/srv/securelibrary/database.
- PRIVATE_STORAGE_PATH=/srv/securelibrary/files.
- POSTGRES_DB, POSTGRES_USER, POSTGRES_PASSWORD.
- BOT_TOKEN — BotFather token.
- STREAM_TOKEN_SECRET and CONVERTER_SHARED_SECRET — different random values, at least 32 characters each.
- SUPER_ADMIN_IDS — your numeric Telegram ID(s), comma-separated.
- MAX_UPLOAD_MB=100 — allowed range is 1–120 MB. ClamAV scan limits are configured for this range.
- BACKUP_GPG_RECIPIENT — optional GPG recipient key ID for encrypting backup files.

Keep the database password alphanumeric because it is inserted into the Compose PostgreSQL URL. Never commit .env, backups or uploaded files.

## 4. Start the stack

From the repository root:

~~~sh
docker compose --env-file .env -f infra/docker-compose.yml config
docker compose --env-file .env -f infra/docker-compose.yml up -d --build
docker compose --env-file .env -f infra/docker-compose.yml ps
docker compose --env-file .env -f infra/docker-compose.yml logs --tail=100 clamav api converter
~~~

The first ClamAV start can take several minutes while its virus database loads. The API waits for PostgreSQL, ClamAV and the converter health checks. If ClamAV is unavailable, file uploads fail closed rather than being stored without a scan.

Caddy obtains and renews TLS certificates after DNS and firewall configuration are correct. Verify:

- https://library.example.com/health
- https://library.example.com/health/ready

Then configure the Telegram bot's Mini App URL to the same HTTPS address and open the bot. The first valid request from an ID listed in SUPER_ADMIN_IDS bootstraps that account as Super Admin.

## 5. Security services

- ClamAV scans each uploaded file before it is written to private storage. Scanner traffic is on a dedicated Docker network with no host-published port; the ClamAV container needs outbound internet access for FreshClam signature updates.
- Office conversion is performed by a separate non-root container. It has a read-only root filesystem, a temporary filesystem, dropped Linux capabilities, no-new-privileges, CPU/memory/process limits, and an internal network with no external route. It receives only the document bytes for the conversion; it does not mount the private document volume or database.
- The API checks file grants and account status for each media request. Signed media cookies are short-lived and file-scoped.
- Inline viewing is not DRM. Screenshots, screen recording, photographing the display and determined extraction of streamed bytes cannot be fully prevented.

## 6. Backups and restore verification

Run a backup:

~~~sh
bash infra/backup.sh
~~~

For encrypted backups, import the recipient's public GPG key and set BACKUP_GPG_RECIPIENT in .env. The script encrypts the database dump and private-file archive, then removes their plaintext copies. Without that setting, the local backup files are plaintext; protect them and encrypt before off-server transfer.

After the script prints its UTC timestamp, test the backup pair on the server (or a secure test host with the private GPG key if backups are encrypted):

~~~sh
bash infra/verify-backup.sh 20261228T220000Z
~~~

The verification script decrypts if needed, restores the PostgreSQL dump into a disposable isolated PostgreSQL container, and extracts the file archive into a temporary directory after path checks. Replace the example timestamp with the actual one printed by the backup script. Copy verified backups off the VM and test this procedure periodically.

## 7. Before real confidential data

Run the first deployment with test documents. Run bash infra/check-antivirus.sh to verify the ClamAV EICAR detection; confirm a normal user cannot access a file until an explicit grant exists; revoke a grant and confirm subsequent media requests fail; test PDF, Office, audio and video previews; and run the backup verification script. Do not treat CI build success as a substitute for these live acceptance tests.
