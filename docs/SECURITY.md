# Security baseline

## Access control
- Deny by default. A Telegram account must exist and be ACTIVE; regular users also need an explicit grant for each published file.
- Verify Telegram Mini App initData on the server with the bot token and reject stale signatures.
- Never accept a Telegram user ID from a request body as proof of identity.
- Super Admin IDs are configured through the server-side `SUPER_ADMIN_IDS` variable.
- Server-side role checks protect administrative operations; actions are written to the audit log.
- Media tickets are HMAC-signed, short-lived, stored in an HttpOnly, Secure, SameSite cookie scoped to one file, and bound to one user and one file. The API checks the user's active status and current file grant on every media/range request.

## File handling
- Never expose the storage volume as a static web directory.
- The application does not encrypt each file before writing it to the Docker volume. Use encrypted host/block storage and encrypt off-server backups for confidential data.
- Never store Telegram file URLs or public object URLs as authorization.
- Restrict file size and extension, then compare the extension with a basic file signature before storing.
- PDF, image, audio and video content is streamed inline. Office files are converted to PDF by LibreOffice running as an unprivileged user in the API container.
- The current release does **not** include malware scanning or a separately isolated conversion worker. Signature checks are not malware detection. Treat arbitrary third-party Office files as untrusted until ClamAV (or equivalent) and a resource-limited conversion worker are deployed.
- No public file URL or download route is provided. Inline preview is not DRM: screenshots, screen recording and determined extraction of streamed bytes cannot be fully prevented.
- Media tickets expire after 15 minutes. Revoking a grant or blocking a user prevents subsequent media requests, but cannot stop bytes already delivered in an active response.

## Operations
- Use HTTPS only and keep secrets outside Git.
- Restrict PostgreSQL to the private container network.
- Keep backups separate from the live VM, encrypt off-server copies and test restores.
- Apply OS, Docker image and npm dependency security updates.
- Rate-limit API requests. The current limiter uses the reverse-proxy client IP and an in-memory store; use a shared store such as Redis if deploying multiple API replicas.
- Log security events without recording bot tokens, Telegram initData or document contents.
- Change the GitHub repository to Private before production. Never commit `.env`, real credentials, uploaded files or database dumps.
