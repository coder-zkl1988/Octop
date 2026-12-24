-- Durable phone receipts. Pairing fingerprints are public IDs, never bearer keys.
CREATE TABLE IF NOT EXISTS companion_tasks (
    user_id BIGINT NOT NULL,
    pairing_id TEXT NOT NULL,
    device_id TEXT NOT NULL,
    task_id TEXT NOT NULL,
    request_digest TEXT NOT NULL,
    source_key TEXT NOT NULL DEFAULT '',
    operation TEXT NOT NULL,
    state TEXT NOT NULL,
    started_ms BIGINT NOT NULL,
    updated_ms BIGINT NOT NULL,
    steps INTEGER NOT NULL DEFAULT 0,
    duration_ms BIGINT NOT NULL DEFAULT 0,
    error_code TEXT,
    trace TEXT NOT NULL DEFAULT '[]',
    summary TEXT NOT NULL DEFAULT '{}',
    terminal_ms BIGINT,
    ack_ms BIGINT,
    result_body BYTEA,
    screenshot BYTEA,
    had_screenshot INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (user_id, pairing_id, device_id, task_id)
);
CREATE INDEX IF NOT EXISTS idx_companion_history ON companion_tasks (user_id, pairing_id, device_id, updated_ms DESC);
CREATE INDEX IF NOT EXISTS idx_companion_expiry ON companion_tasks (updated_ms);
UPDATE _schema_version SET version = 33;
