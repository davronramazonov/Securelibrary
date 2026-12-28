# Cloudflare deployment path

This is the Cloudflare Worker API implementation for the existing Secure Library Mini App. It uses the existing D1 binding named `securelibrary-db` and R2 binding named `Files`.

## Important limits before production
- This Worker version enforces Telegram Mini App signature validation, active-user status, roles, file-level grants, private R2 reads, short-lived file-specific HttpOnly media tickets, range streaming and audit logs.
- Upload limit is deliberately 25 MiB per file for this initial Cloudflare path.
- **This Worker does not run ClamAV or Office-to-PDF conversion.** It checks filename extension and file signatures only. Do not upload confidential or untrusted files until a malware-scanning workflow and Office preview conversion service are added and tested. PDF, images, audio and video can be served; Office files are stored but their in-app PDF preview is not yet implemented.
- Cloudflare Worker/D1/R2 deployment is not a like-for-like replacement for the Docker stack's ClamAV, isolated LibreOffice converter and PostgreSQL. Do not call this production-ready until the missing controls are addressed and acceptance tests pass.

## 1. Bindings
In the Worker dashboard, Settings → Bindings:
- D1 database: variable name exactly `securelibrary-db`, select the existing database.
- R2 bucket: variable name exactly `Files`, select `securelibrary-files`.
The repository's `wrangler.jsonc` is a template; replace the D1 database_id with the real ID before using Wrangler CLI. Do not create duplicate buckets or databases.

## 2. Database
Run the SQL in `schema.sql` once in the existing D1 database Console, or with Wrangler after setting database_id:
```sh
npx wrangler d1 execute securelibrary-db --remote --file=./schema.sql
```
This creates users, files, file_permissions and audit_logs. It does not delete existing data.

## 3. Secrets and variables
Worker Settings → Variables and Secrets. Add these as **Secrets**, not plaintext variables:
- `BOT_TOKEN`: Telegram bot token.
- `SUPER_ADMIN_ID`: your numeric Telegram user ID (one ID only).
- `STREAM_TOKEN_SECRET`: random secret, at least 32 characters.

Add this as a normal variable:
- `WEB_APP_URL`: your deployed Mini App HTTPS URL.
Optional secret:
- `TELEGRAM_WEBHOOK_SECRET`: random webhook secret.

Never paste secrets into GitHub, source code, screenshots or chat.

## 4. Deploy
Connect the GitHub repository to this Worker or deploy from the worker folder:
```sh
cd cloudflare
npm install
npx wrangler deploy
```
Worker entry point: `cloudflare/src/index.ts`. API base must be the same origin or set `VITE_API_URL` to the Worker URL when building the web app.

## 5. Telegram webhook
After the Worker is deployed, set Telegram's webhook to:
`https://YOUR-WORKER-DOMAIN/telegram/webhook`
If using TELEGRAM_WEBHOOK_SECRET, supply the same secret in Telegram's setWebhook request as secret_token. Keep only one bot runtime active; stop the old long-polling bot.

## 6. Admin flow
1. Open the Mini App as the Telegram account whose ID is SUPER_ADMIN_ID.
2. Super Admin is bootstrapped automatically after valid Telegram initData.
3. In the admin panel, allow a Telegram ID.
4. Promote selected active users to ADMIN. Only Super Admin can do this.
5. Upload a file, publish it, and grant access to active users.
6. Revoke grants or block users at any time. Every administrative action is written to audit_logs.

## Security notes
- R2 public access must remain disabled. Do not enable the R2 public development URL or add a public custom domain to the bucket.
- The Worker never returns R2 object URLs; media is streamed only after a signed, user-bound, file-specific cookie is validated and current permission is rechecked.
- Screenshots, screen recording and capturing streamed bytes cannot be technically prevented by a web app.
