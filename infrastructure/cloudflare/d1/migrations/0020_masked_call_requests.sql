-- Short-lived audit and rate-limiting records for Edesy callbacks.
-- QR and vehicle authorization is read from the live resolver. Neither phone
-- number is stored here. The target, caller and IP use keyed, purpose-specific hashes.
CREATE TABLE IF NOT EXISTS masked_call_requests (
    id TEXT PRIMARY KEY,
    qr_hash TEXT NOT NULL,
    target_hash TEXT NOT NULL,
    caller_hash TEXT NOT NULL,
    ip_hash TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN (
        'RESERVED', 'CODE_SENT', 'VERIFYING', 'STARTING', 'ACCEPTED', 'FAILED', 'UNKNOWN'
    )),
    attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 3),
    provider_call_id TEXT UNIQUE,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    started_at INTEGER
);

CREATE INDEX IF NOT EXISTS masked_call_caller_time ON masked_call_requests(caller_hash, created_at);
CREATE INDEX IF NOT EXISTS masked_call_ip_time ON masked_call_requests(ip_hash, created_at);
CREATE INDEX IF NOT EXISTS masked_call_target_time ON masked_call_requests(target_hash, started_at);
CREATE INDEX IF NOT EXISTS masked_call_global_time ON masked_call_requests(started_at);
CREATE INDEX IF NOT EXISTS masked_call_created_at ON masked_call_requests(created_at);
