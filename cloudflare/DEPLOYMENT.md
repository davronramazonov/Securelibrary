# Cloudflare Worker deployment

This Worker is adapted to the D1 schema already present in the user's account:
- users(telegram_id, username, first_name, role, status, created_at, updated_at)
- files(id, name, object_key, mime_type, size_bytes, checksum, uploaded_by, status, created_at)
- file_permissions(id, file_id, telegram_id, granted_by, status, created_at, updated_at)
- audit_logs(id, actor_telegram_id, action, target_type, target_id, details, created_at)

**Do not drop, reset, or recreate the existing D1 tables.** `schema.sql` adds indexes only.

## Existing bindings
Worker Settings → Bindings:
- D1: binding name exactly `securelibrary-db`, select the existing D1 database.
- R2: binding name exactly `Files`, select bucket `securelibrary-files`.
Keep R2 public access and the public development URL disabled.

## Secrets
Worker Settings → Variables and Secrets. Add as Secrets:
- `BOT_TOKEN`: Telegram bot token.
- `SUPER_ADMIN_ID`: your numeric Telegram ID.
- `STREAM_TOKEN_SECRET`: random value of at least 32 characters.
Optional secret: `TELEGRAM_WEBHOOK_SECRET`.
Add normal variable `WEB_APP_URL` with the HTTPS URL of the Mini App.

Never put these values in GitHub or source code.

## Deploy
Connect this repository to the existing Worker, with root directory `cloudflare`, or deploy from a computer with Wrangler:
```sh
cd cloudflare
npm install
npx wrangler deploy
``
The Wrangler config is a template. Replace the placeholder D1 database_id with the real ID before CLI deployment. If you deploy from the dashboard using existing bindings, preserve those bindings.

## Telegram
After deployment set the bot webhook to `https://YOUR-WORKER-DOMAIN/telegram/webhook`. If you set TELEGRAM_WEBHOOK_SECRET, pass the same value as Telegram's webhook secret_token. Disable the old long-polling bot so two bot runtimes do not compete.

## Admin operations
Open the Mini App from the Telegram account whose ID is SUPER_ADMIN_ID. Super Admin is created/activated automatically. The panel then allows:
- activating a user by Telegram ID;
- promoting an active user to ADMIN or changing them back to USER;
- blocking a user;
- uploading, hiding/publishing and deleting files;
- granting and revoking file-specific access;
- viewing the audit log.

## Security and limitations
- Default deny: unknown or blocked users cannot access the app; regular users see only files with an active grant.
- R2 object URLs are never returned. Media uses a 10-minute HttpOnly cookie, and the Worker checks the user's current status and file grant on each stream request.
- Upload is limited to 25 MiB and file extension/signature checks are performed.
- **This Cloudflare Worker build does not include ClamAV malware scanning or Office-to-PDF conversion.** Do not upload confidential or untrusted documents until malware scanning and Office preview conversion are integrated and tested. PDF, images, audio and video streaming are supported; Office files are stored but not yet rendered as PDF in the Mini App.
- Browser viewing cannot prevent screenshots, screen recordings or a determined user capturing displayed content.
