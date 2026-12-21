-- MCP access tokens (Bearer auth for /api/mcp). Plaintext is shown once at creation;
-- only the SHA-256 hash is stored. Deleting the account cascades here.

CREATE TABLE mcp_tokens (
	id INTEGER PRIMARY KEY,
	user_id INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
	name TEXT NOT NULL,
	token_hash TEXT NOT NULL UNIQUE,
	token_prefix TEXT NOT NULL,
	can_submit INTEGER NOT NULL DEFAULT 0 CHECK (can_submit IN (0, 1)),
	last_used_at INTEGER,
	expires_at INTEGER NOT NULL,
	created_at INTEGER NOT NULL
);

CREATE INDEX mcp_tokens_user ON mcp_tokens (user_id);
