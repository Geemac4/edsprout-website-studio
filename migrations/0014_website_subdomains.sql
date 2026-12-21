-- EdSprout-provided hostnames are allocated from one verified wildcard base domain.
-- The base domain is configured only after its wildcard DNS and TLS routing are ready.
CREATE TABLE website_subdomains (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  website_id TEXT NOT NULL,
  slug TEXT NOT NULL,
  hostname TEXT NOT NULL COLLATE NOCASE UNIQUE,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended')),
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  FOREIGN KEY (tenant_id, website_id) REFERENCES websites(tenant_id, id) ON DELETE CASCADE,
  UNIQUE (tenant_id, website_id),
  CHECK (hostname = lower(hostname)),
  CHECK (length(hostname) BETWEEN 4 AND 253),
  CHECK (length(slug) BETWEEN 1 AND 63)
);

CREATE INDEX idx_website_subdomains_hostname
  ON website_subdomains(hostname, status);

-- A hostname can belong to either a customer-owned domain or an EdSprout subdomain,
-- never both. Keep the uniqueness rule in the database, not only in application code.
CREATE TRIGGER trg_subdomain_hostname_not_custom_domain_insert
BEFORE INSERT ON website_subdomains
WHEN EXISTS (SELECT 1 FROM custom_domains WHERE hostname = NEW.hostname AND status <> 'removed')
BEGIN
  SELECT RAISE(ABORT, 'hostname already reserved');
END;

CREATE TRIGGER trg_subdomain_hostname_not_custom_domain_update
BEFORE UPDATE OF hostname ON website_subdomains
WHEN EXISTS (SELECT 1 FROM custom_domains WHERE hostname = NEW.hostname AND status <> 'removed')
BEGIN
  SELECT RAISE(ABORT, 'hostname already reserved');
END;

CREATE TRIGGER trg_custom_domain_hostname_not_subdomain_insert
BEFORE INSERT ON custom_domains
WHEN EXISTS (SELECT 1 FROM website_subdomains WHERE hostname = NEW.hostname)
BEGIN
  SELECT RAISE(ABORT, 'hostname already reserved');
END;

CREATE TRIGGER trg_custom_domain_hostname_not_subdomain_update
BEFORE UPDATE OF hostname ON custom_domains
WHEN EXISTS (SELECT 1 FROM website_subdomains WHERE hostname = NEW.hostname)
BEGIN
  SELECT RAISE(ABORT, 'hostname already reserved');
END;
