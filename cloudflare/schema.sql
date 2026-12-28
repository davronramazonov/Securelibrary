CREATE TABLE IF NOT EXISTS users (
 id TEXT PRIMARY KEY, telegram_id TEXT NOT NULL UNIQUE, username TEXT, first_name TEXT, role TEXT NOT NULL DEFAULT 'USER' CHECK(role IN ('USER','ADMIN','SUPER_ADMIN')),
 status TEXT NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','ACTIVE','BLOCKED')), created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_users_status ON users(status);
CREATE TABLE IF NOT EXISTS files (
 id TEXT PRIMARY KEY, title TEXT NOT NULL, original_name TEXT NOT NULL, mime_type TEXT NOT NULL, size_bytes INTEGER NOT NULL,
 storage_key TEXT NOT NULL UNIQUE, is_published INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'ACTIVE',
 uploaded_by TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_files_status_created ON files(status,created_at);
CREATE TABLE IF NOT EXISTS file_permissions (
 id TEXT PRIMARY KEY, file_id TEXT NOT NULL REFERENCES files(id) ON DELETE CASCADE, telegram_id TEXT NOT NULL REFERENCES users(telegram_id) ON DELETE CASCADE,
 status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK(status IN ('ACTIVE','REVOKED')), created_at TEXT NOT NULL, UNIQUE(file_id,telegram_id)
);
CREATE INDEX IF NOT EXISTS idx_permissions_user_status ON file_permissions(telegram_id,status);
CREATE INDEX IF NOT EXISTS idx_permissions_file_status ON file_permissions(file_id,status);
CREATE TABLE IF NOT EXISTS audit_logs (
 id TEXT PRIMARY KEY, actor_id TEXT, actor_telegram_id TEXT NOT NULL, action TEXT NOT NULL, target_type TEXT, target_id TEXT, created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at);
