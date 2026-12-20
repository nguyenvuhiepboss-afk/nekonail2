-- MCP Phase 1 security hardening (additive only; 0001-0005 remain immutable).
-- Backup Preview D1 via Time Travel bookmark before applying to Preview.

-- Recreate mcp_user_permission_revokes_tokens to also revoke active MCP tokens
-- whenever is_service_account changes (especially from 1 back to 0).
DROP TRIGGER IF EXISTS mcp_user_permission_revokes_tokens;
CREATE TRIGGER mcp_user_permission_revokes_tokens
AFTER UPDATE OF role, is_active, is_service_account ON users
WHEN NEW.role <> 'admin' OR NEW.is_active = 0 OR NEW.is_service_account <> OLD.is_service_account
BEGIN
    UPDATE mcp_tokens
    SET revoked_at = CAST(strftime('%s', 'now') AS INTEGER)
    WHERE user_id = OLD.id AND revoked_at IS NULL;
END;
