-- Keep the prior state in the same batch as the mutation and remove it before committing.
ALTER TABLE mutation_keys ADD COLUMN audit_before TEXT
    CHECK (audit_before IS NULL OR json_valid(audit_before));

CREATE INDEX audit_log_recent ON audit_log(created_at DESC, id DESC);
