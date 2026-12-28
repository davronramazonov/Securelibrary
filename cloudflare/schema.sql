-- The D1 tables already created in your account are the source of truth.
-- This file only adds indexes if they are missing. It does not drop or recreate data.
CREATE INDEX IF NOT EXISTS idx_users_status ON users(status);
CREATE INDEX IF NOT EXISTS idx_files_status_created ON files(status,created_at);
CREATE INDEX IF NOT EXISTS idx_permissions_user_status ON file_permissions(telegram_id,status);
CREATE INDEX IF NOT EXISTS idx_permissions_file_status ON file_permissions(file_id,status);
CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at);
