-- Customer identity verification links and per-turn MCP assertion nonces.
-- Additive only (0001-0007 remain immutable; does not depend on 0007).
-- Back up target D1 database via Time Travel bookmark before applying.

CREATE TABLE customer_identity_links (
    id TEXT PRIMARY KEY NOT NULL CHECK (length(id) BETWEEN 1 AND 128),
    customer_id TEXT NOT NULL REFERENCES customers(id),
    channel TEXT NOT NULL CHECK (channel IN ('messenger', 'zalo', 'telegram')),
    page_id TEXT NOT NULL CHECK (
        length(page_id) BETWEEN 1 AND 128 AND page_id NOT GLOB '*[^A-Za-z0-9_-]*'
    ),
    sender_id TEXT NOT NULL CHECK (
        length(sender_id) BETWEEN 1 AND 128 AND sender_id NOT GLOB '*[^A-Za-z0-9_-]*'
    ),
    method TEXT NOT NULL CHECK (method IN ('staff_call_otp')),
    verified_by TEXT NOT NULL REFERENCES users(id),
    verified_at INTEGER NOT NULL CHECK (verified_at > 0),
    expires_at INTEGER NOT NULL CHECK (expires_at > verified_at),
    revoked_at INTEGER CHECK (revoked_at IS NULL OR revoked_at > 0),
    revoked_by TEXT REFERENCES users(id),
    revoke_reason TEXT CHECK (
        revoke_reason IS NULL
        OR revoke_reason IN ('manual', 'phone_changed', 'customer_merged', 'owner_changed', 'expired_rotated')
    ),
    created_at INTEGER NOT NULL DEFAULT (CAST(strftime('%s', 'now') AS INTEGER)) CHECK (created_at > 0),
    CHECK (revoked_at IS NOT NULL OR (revoked_by IS NULL AND revoke_reason IS NULL))
) STRICT;

-- At most one active link per (channel, page_id, sender_id).
CREATE UNIQUE INDEX customer_identity_links_active_unique
    ON customer_identity_links(channel, page_id, sender_id)
    WHERE revoked_at IS NULL;

CREATE INDEX customer_identity_links_customer
    ON customer_identity_links(customer_id, revoked_at);

CREATE TABLE customer_link_challenges (
    id TEXT PRIMARY KEY NOT NULL CHECK (length(id) BETWEEN 1 AND 128),
    customer_id TEXT NOT NULL REFERENCES customers(id),
    channel TEXT NOT NULL CHECK (channel IN ('messenger', 'zalo', 'telegram')),
    page_id TEXT NOT NULL CHECK (
        length(page_id) BETWEEN 1 AND 128 AND page_id NOT GLOB '*[^A-Za-z0-9_-]*'
    ),
    sender_id TEXT NOT NULL CHECK (
        length(sender_id) BETWEEN 1 AND 128 AND sender_id NOT GLOB '*[^A-Za-z0-9_-]*'
    ),
    code_salt TEXT NOT NULL CHECK (length(code_salt) = 32 AND code_salt NOT GLOB '*[^a-f0-9]*'),
    code_digest TEXT NOT NULL CHECK (length(code_digest) = 64 AND code_digest NOT GLOB '*[^a-f0-9]*'),
    attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0 AND attempts <= max_attempts),
    max_attempts INTEGER NOT NULL DEFAULT 5 CHECK (max_attempts BETWEEN 1 AND 10),
    expires_at INTEGER NOT NULL CHECK (expires_at > created_at),
    consumed_at INTEGER CHECK (consumed_at IS NULL OR consumed_at > 0),
    consumed_request_id TEXT UNIQUE CHECK (
        consumed_request_id IS NULL OR length(consumed_request_id) BETWEEN 1 AND 128
    ),
    revoked_at INTEGER CHECK (revoked_at IS NULL OR revoked_at > 0),
    created_by TEXT NOT NULL REFERENCES users(id),
    created_at INTEGER NOT NULL DEFAULT (CAST(strftime('%s', 'now') AS INTEGER)) CHECK (created_at > 0),
    CHECK ((consumed_at IS NULL) = (consumed_request_id IS NULL))
) STRICT;

CREATE INDEX customer_link_challenges_active
    ON customer_link_challenges(channel, page_id, sender_id, consumed_at, revoked_at, expires_at);

CREATE INDEX customer_link_challenges_customer
    ON customer_link_challenges(customer_id, created_at DESC);

CREATE TABLE mcp_assertion_nonces (
    jti_digest TEXT PRIMARY KEY NOT NULL CHECK (
        length(jti_digest) = 64 AND jti_digest NOT GLOB '*[^a-f0-9]*'
    ),
    service_user_id TEXT NOT NULL REFERENCES users(id),
    expires_at INTEGER NOT NULL CHECK (expires_at > 0),
    created_at INTEGER NOT NULL DEFAULT (CAST(strftime('%s', 'now') AS INTEGER)) CHECK (created_at > 0)
) STRICT;

CREATE INDEX mcp_assertion_nonces_expiry ON mcp_assertion_nonces(expires_at);

-- Automatically revoke active links and in-flight challenges when customer phone changes.
CREATE TRIGGER customer_phone_change_revokes_links
AFTER UPDATE OF phone_normalized, phone_raw ON customers
WHEN NEW.phone_normalized <> OLD.phone_normalized OR NEW.phone_raw <> OLD.phone_raw
BEGIN
    UPDATE customer_identity_links
    SET revoked_at = CAST(strftime('%s', 'now') AS INTEGER),
        revoke_reason = 'phone_changed'
    WHERE customer_id = OLD.id AND revoked_at IS NULL;

    UPDATE customer_link_challenges
    SET revoked_at = CAST(strftime('%s', 'now') AS INTEGER)
    WHERE customer_id = OLD.id AND consumed_at IS NULL AND revoked_at IS NULL;
END;

-- Preserve link history for audit traceability; revoke by setting revoked_at.
CREATE TRIGGER customer_identity_links_no_delete
BEFORE DELETE ON customer_identity_links
BEGIN
    SELECT RAISE(ABORT, 'IDENTITY_LINK_HISTORY');
END;
