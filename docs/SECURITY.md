# Security baseline

## Access control
- Deny by default. A Telegram account must exist and be ACTIVE; regular users also need an explicit grant for each published file.
- Verify Telegram Mini App initData on the server with the bot token and reject stale signatures.
- Never accept a Telegram user ID from a request body as proof of identity.
- Super Admin IDs are configured through the server-side SUPER_ADMIN_IDS variable.
- Server-side role checks protect administrative operations; actions are written to the audit log.
- Media tickets are HMAC-signed, short-lived, stored in an HttpOnly, Secure, SameSite cookie scoped to one file, and bound to one user and one file. The API checks the user's active status and current file grant on every media/range request.

## File handling
- Never expose the storage volume as a static web directory.
- The API performs file extension and basic signature checks, then scans the complete upload through ClamAV INSTREAM before writing it to private storage. Scanner errors fail closed: upload is rejected if ClamAV is unavailable.
- ClamAV is on a dedicated Docker network, has no published host port, persists its signature database, and needs outbound internet access for FreshClam signature updates. Only the API and ClamAV join this scanner network.
- ClamAV is signature-based malware detection, not a guarantee that every malicious file will be detected. Encrypted archives/documents, Office files containing OLE2 macros, and files exceeding configured scan limits are rejected by the current scanner policy. Zero-day malware and unsupported file structures remain risks. Keep the scanner updated and review its logs.
- Office conversion is delegated to a separate non-root converter container. It has a read-only root filesystem, a bounded temporary filesystem, no added Linux capabilities, no-new-privileges, CPU/memory/process limits and an internal network with no external route. It receives only the source document bytes; it does not mount the private storage or database.
- Conversion time and memory are bounded. Treat conversion failures as rejected previews; never bypass the scan or conversion controls.
- Database and private files use explicit host bind-mount paths so they can reside on an encrypted OCI Block Volume. The application itself does not encrypt each file. OCI Block Volumes are encrypted at rest by the provider; use encrypted off-server backups as well.
- No public file URL or download route is provided. Inline preview is not DRM: screenshots, screen recording and determined extraction of streamed bytes cannot be fully prevented.
- Media tickets expire after 15 minutes. Revoking a grant or blocking a user prevents subsequent media requests, but cannot stop bytes already delivered in an active response.

## Operations
- Use HTTPS only and keep secrets outside Git.
- Restrict PostgreSQL, ClamAV and converter services to their private Docker networks.
- Keep backups separate from the live VM, encrypt off-server copies and run infra/verify-backup.sh against each backup set before relying on it.
- Apply OS, Docker image and npm dependency security updates.
- Rate-limit API requests. The current limiter uses the reverse-proxy client IP and an in-memory store; use a shared store such as Redis if deploying multiple API replicas.
- Log security events without recording bot tokens, Telegram initData or document contents.
- Change the GitHub repository to Private before production. Never commit .env, real credentials, uploaded files or database dumps.
- A successful CI run proves compilation and configured checks only. Complete live acceptance tests and an independent security review before storing highly confidential material.
