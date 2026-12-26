-- BestCheat v19 cloud license schema (Cloudflare D1 / SQLite)
-- Apply with: wrangler d1 execute ech0-keys-db --remote --file=schema.sql

CREATE TABLE IF NOT EXISTS keys (
    id TEXT PRIMARY KEY,
    key_hash TEXT NOT NULL UNIQUE,
    plan TEXT NOT NULL DEFAULT 'standard',
    expires_at INTEGER,
    max_hwids INTEGER NOT NULL DEFAULT 1,
    banned INTEGER NOT NULL DEFAULT 0,
    note TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL,
    last_seen_at INTEGER
);

CREATE INDEX IF NOT EXISTS idx_keys_hash ON keys (key_hash);
CREATE INDEX IF NOT EXISTS idx_keys_created ON keys (created_at);

CREATE TABLE IF NOT EXISTS bindings (
    key_id TEXT NOT NULL,
    hwid TEXT NOT NULL,
    first_seen INTEGER NOT NULL,
    last_seen INTEGER NOT NULL,
    PRIMARY KEY (key_id, hwid),
    FOREIGN KEY (key_id) REFERENCES keys (id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_bindings_key ON bindings (key_id);

CREATE TABLE IF NOT EXISTS events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    key_id TEXT NOT NULL DEFAULT '',
    hwid TEXT NOT NULL DEFAULT '',
    kind TEXT NOT NULL,
    ip_hash TEXT NOT NULL DEFAULT '',
    at INTEGER NOT NULL,
    meta TEXT NOT NULL DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_events_rate ON events (kind, ip_hash, at);
CREATE INDEX IF NOT EXISTS idx_events_at ON events (at);
