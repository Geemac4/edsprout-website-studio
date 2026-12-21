CREATE TABLE membership_invitations (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  email_normalized TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin','editor','viewer')),
  token_hash TEXT NOT NULL UNIQUE,
  invited_by TEXT NOT NULL REFERENCES users(id),
  accepted_by TEXT REFERENCES users(id),
  expires_at TEXT NOT NULL,
  accepted_at TEXT,
  revoked_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  CHECK (accepted_at IS NULL OR revoked_at IS NULL)
);
CREATE INDEX idx_membership_invitations_tenant_email ON membership_invitations(tenant_id, email_normalized, created_at DESC);
CREATE INDEX idx_membership_invitations_expiry ON membership_invitations(expires_at) WHERE accepted_at IS NULL AND revoked_at IS NULL;
