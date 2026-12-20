-- MCP Phase 1 integration schema (additive only; 0001-0004 remain immutable).
-- Backup Preview D1 via Time Travel bookmark before applying to Preview.

ALTER TABLE users ADD COLUMN is_service_account INTEGER NOT NULL DEFAULT 0
    CHECK (is_service_account IN (0, 1));

CREATE INDEX users_active_human_admins ON users(id)
    WHERE role = 'admin' AND is_active = 1 AND is_service_account = 0;

CREATE TABLE mcp_tokens (
    id TEXT PRIMARY KEY NOT NULL CHECK (length(id) BETWEEN 1 AND 128),
    name TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 120),
    env TEXT NOT NULL CHECK (env IN ('preview', 'production')),
    token_prefix TEXT NOT NULL CHECK (
        length(token_prefix) BETWEEN 1 AND 16
        AND (
            (env = 'preview' AND token_prefix GLOB 'nk_mcp_prev_*')
            OR (env = 'production' AND token_prefix GLOB 'nk_mcp_prod_*')
        )
    ),
    token_digest TEXT NOT NULL UNIQUE CHECK (
        length(token_digest) = 64 AND token_digest NOT GLOB '*[^a-f0-9]*'
    ),
    user_id TEXT NOT NULL REFERENCES users(id),
    scopes_json TEXT NOT NULL CHECK (json_valid(scopes_json) AND json_type(scopes_json) = 'array'),
    expires_at INTEGER NOT NULL CHECK (expires_at > 0),
    revoked_at INTEGER CHECK (revoked_at IS NULL OR revoked_at > 0),
    revoked_by TEXT REFERENCES users(id),
    last_used_at INTEGER CHECK (last_used_at IS NULL OR last_used_at > 0),
    created_by TEXT NOT NULL REFERENCES users(id),
    created_at INTEGER NOT NULL DEFAULT (CAST(strftime('%s', 'now') AS INTEGER)) CHECK (created_at > 0),
    CHECK (revoked_at IS NOT NULL OR revoked_by IS NULL)
) STRICT;

CREATE INDEX mcp_tokens_active ON mcp_tokens(revoked_at, expires_at);
CREATE INDEX mcp_tokens_user ON mcp_tokens(user_id);

CREATE TABLE mcp_rate_windows (
    bucket TEXT PRIMARY KEY NOT NULL CHECK (length(bucket) BETWEEN 1 AND 256),
    minute INTEGER NOT NULL CHECK (minute >= 0),
    requests INTEGER NOT NULL CHECK (requests > 0),
    expires_at INTEGER NOT NULL CHECK (expires_at > 0)
) STRICT;

CREATE INDEX mcp_rate_windows_expiry ON mcp_rate_windows(expires_at);

-- Recreate users_keep_active_admin to count only human active admins (is_service_account = 0).
DROP TRIGGER IF EXISTS users_keep_active_admin;
CREATE TRIGGER users_keep_active_admin
BEFORE UPDATE OF role, is_active, is_service_account ON users
WHEN OLD.role = 'admin' AND OLD.is_active = 1 AND OLD.is_service_account = 0
    AND (NEW.role <> 'admin' OR NEW.is_active <> 1 OR NEW.is_service_account <> 0)
    AND NOT EXISTS (
        SELECT 1 FROM users
        WHERE role = 'admin' AND is_active = 1 AND is_service_account = 0 AND id <> OLD.id
    )
BEGIN
    SELECT RAISE(ABORT, 'LAST_ADMIN');
END;

-- Prevent attaching web login credentials to a service account.
CREATE TRIGGER mcp_service_no_credentials_insert
BEFORE INSERT ON admin_credentials
WHEN EXISTS (SELECT 1 FROM users WHERE id = NEW.user_id AND is_service_account = 1)
BEGIN
    SELECT RAISE(ABORT, 'SERVICE_ACCOUNT_CREDENTIALS');
END;

CREATE TRIGGER mcp_service_no_credentials_update
BEFORE UPDATE OF user_id ON admin_credentials
WHEN EXISTS (SELECT 1 FROM users WHERE id = NEW.user_id AND is_service_account = 1)
BEGIN
    SELECT RAISE(ABORT, 'SERVICE_ACCOUNT_CREDENTIALS');
END;

-- Prevent converting a human user with credentials or bills into a service account.
CREATE TRIGGER mcp_user_to_service_guard
BEFORE UPDATE OF is_service_account ON users
WHEN OLD.is_service_account = 0 AND NEW.is_service_account = 1
    AND (
        EXISTS (SELECT 1 FROM admin_credentials WHERE user_id = OLD.id)
        OR EXISTS (SELECT 1 FROM bills WHERE staff_id = OLD.id)
    )
BEGIN
    SELECT RAISE(ABORT, 'USER_CANNOT_BECOME_SERVICE_ACCOUNT');
END;

-- Revoke active MCP tokens immediately when role drops from admin or user is deactivated.
CREATE TRIGGER mcp_user_permission_revokes_tokens
AFTER UPDATE OF role, is_active ON users
WHEN NEW.role <> 'admin' OR NEW.is_active = 0
BEGIN
    UPDATE mcp_tokens
    SET revoked_at = CAST(strftime('%s', 'now') AS INTEGER)
    WHERE user_id = OLD.id AND revoked_at IS NULL;
END;

-- Safeguard: revoke MCP tokens if a human account linked to them rotates password or username.
CREATE TRIGGER mcp_password_change_revokes_mcp_tokens
AFTER UPDATE OF password_hash, username ON admin_credentials
WHEN OLD.password_hash <> NEW.password_hash OR OLD.username <> NEW.username
BEGIN
    UPDATE mcp_tokens
    SET revoked_at = CAST(strftime('%s', 'now') AS INTEGER)
    WHERE user_id = OLD.user_id AND revoked_at IS NULL;
END;

-- Preserve token rows for audit traceability; revoke by setting revoked_at.
CREATE TRIGGER mcp_tokens_no_delete
BEFORE DELETE ON mcp_tokens
BEGIN
    SELECT RAISE(ABORT, 'MCP_TOKEN_HISTORY');
END;
