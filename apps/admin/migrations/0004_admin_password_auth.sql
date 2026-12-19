CREATE TABLE admin_credentials (
    user_id TEXT PRIMARY KEY NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    username TEXT NOT NULL UNIQUE CHECK (
        length(username) BETWEEN 3 AND 64 AND username GLOB '[a-z0-9]*'
        AND username NOT GLOB '*[^a-z0-9._-]*'
    ),
    password_hash TEXT NOT NULL,
    password_changed_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
) STRICT;

CREATE TABLE admin_sessions (
    token_digest TEXT PRIMARY KEY NOT NULL CHECK (length(token_digest) = 64),
    user_id TEXT NOT NULL REFERENCES admin_credentials(user_id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL
) STRICT;

CREATE INDEX admin_sessions_user ON admin_sessions(user_id);
CREATE INDEX admin_sessions_expiry ON admin_sessions(expires_at);

CREATE TABLE admin_login_limits (
    bucket TEXT PRIMARY KEY NOT NULL,
    attempts INTEGER NOT NULL CHECK (attempts > 0),
    expires_at INTEGER NOT NULL
) STRICT;

CREATE INDEX admin_login_limits_expiry ON admin_login_limits(expires_at);

CREATE TRIGGER admin_password_change_revokes_sessions
AFTER UPDATE OF password_hash, username ON admin_credentials
WHEN OLD.password_hash <> NEW.password_hash OR OLD.username <> NEW.username
BEGIN
    DELETE FROM admin_sessions WHERE user_id = OLD.user_id;
END;

CREATE TRIGGER admin_permission_change_revokes_sessions
AFTER UPDATE OF role, is_active ON users
WHEN NEW.role <> 'admin' OR NEW.is_active = 0
BEGIN
    DELETE FROM admin_sessions WHERE user_id = OLD.id;
END;
