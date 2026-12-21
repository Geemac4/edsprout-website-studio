-- Custom domains are owned by a website within one tenant.
-- A hostname remains globally reserved while pending or active to prevent
-- two clients from claiming the same public address.
CREATE TABLE custom_domains (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  website_id TEXT NOT NULL,
  hostname TEXT NOT NULL COLLATE NOCASE UNIQUE,
  status TEXT NOT NULL DEFAULT 'pending_verification'
    CHECK (status IN ('pending_verification','pending_provider','active','failed','removed')),
  verification_token_hash TEXT NOT NULL,
  verification_method TEXT NOT NULL DEFAULT 'dns_txt'
    CHECK (verification_method IN ('dns_txt')),
  provider_hostname_id TEXT UNIQUE,
  certificate_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (certificate_status IN ('pending','active','failed')),
  is_primary INTEGER NOT NULL DEFAULT 0 CHECK (is_primary IN (0,1)),
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  verified_at TEXT,
  activated_at TEXT,
  removed_at TEXT,
  FOREIGN KEY (tenant_id, website_id) REFERENCES websites(tenant_id, id) ON DELETE CASCADE,
  CHECK (hostname = lower(hostname)),
  CHECK (length(hostname) BETWEEN 4 AND 253),
  CHECK (
    (status = 'active' AND verified_at IS NOT NULL AND activated_at IS NOT NULL AND certificate_status = 'active')
    OR status <> 'active'
  )
);

CREATE INDEX idx_custom_domains_website ON custom_domains(tenant_id, website_id, status);
CREATE UNIQUE INDEX idx_custom_domains_one_primary
  ON custom_domains(tenant_id, website_id)
  WHERE is_primary = 1 AND status = 'active';
CREATE INDEX idx_custom_domains_provider ON custom_domains(provider_hostname_id)
  WHERE provider_hostname_id IS NOT NULL;
