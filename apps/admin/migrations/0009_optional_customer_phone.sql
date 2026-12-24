PRAGMA defer_foreign_keys = ON;

CREATE TABLE customers_phone_migration AS SELECT * FROM customers;
DROP TABLE customers;

CREATE TABLE customers (
    id TEXT PRIMARY KEY NOT NULL,
    full_name TEXT NOT NULL CHECK (length(trim(full_name)) > 0),
    name_search TEXT NOT NULL CHECK (length(trim(name_search)) > 0),
    phone_raw TEXT NOT NULL,
    phone_normalized TEXT UNIQUE CHECK (
        phone_normalized GLOB '0[0-9]*'
        AND phone_normalized NOT GLOB '*[^0-9]*'
        AND length(phone_normalized) BETWEEN 10 AND 11
    ),
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    CHECK ((phone_normalized IS NULL AND phone_raw = '')
        OR (phone_normalized IS NOT NULL AND length(trim(phone_raw)) > 0))
) STRICT;

-- Reinsert the original parent IDs so SQLite resolves the deferred appointment references.
INSERT INTO customers (id, full_name, name_search, phone_raw, phone_normalized, created_at, updated_at)
SELECT id, full_name, name_search, phone_raw, phone_normalized, created_at, updated_at
FROM customers_phone_migration;
DROP TABLE customers_phone_migration;
