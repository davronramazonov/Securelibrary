# Security baseline

## Access control
- Deny by default. A Telegram account must exist, be ACTIVE, and have an explicit file grant unless it is a privileged administrator.
- Verify Telegram Mini App initData on the server with the bot token and reject stale signatures.
- Never accept a Telegram user ID from a request body as proof of identity.
- Super Admin IDs are configured through the server-side SUPER_ADMIN_IDS secret.
- Admin actions must be role-checked on the server and written to the audit log.

## File handling
- Never expose the storage volume as a static web directory.
- Never store Telegram file URLs or public object URLs as authorization.
- Validate file size, extension, MIME type, and file signature before processing.
- Use malware scanning and isolated document conversion before enabling Office previews.
- Stream only after re-checking user status and the file-specific grant.
- Use short-lived internal stream sessions, restrictive cache headers, and range request validation for media.
- Do not offer a download route. Inline preview is not DRM: screenshots and screen recording cannot be fully prevented.

## Operations
- Use HTTPS only.
- Keep secrets outside Git and rotate any exposed credentials.
- Restrict database network access to the private container network.
- Encrypt backups and test restore procedures.
- Apply OS, Docker image, and npm dependency security updates.
- Rate-limit authentication and administrative endpoints.
- Log security events without recording bot tokens, initData, or document contents.
