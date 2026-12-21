-- A release keeps an immutable manifest of the exact media objects it uses.
-- This lets published pages keep working when an owner removes an image from
-- the editable media library. Objects referenced by any release are retained.
CREATE TABLE website_release_assets (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  website_id TEXT NOT NULL,
  release_id TEXT NOT NULL,
  asset_id TEXT NOT NULL,
  storage_key TEXT NOT NULL,
  mime_type TEXT NOT NULL CHECK (mime_type IN ('image/jpeg','image/png','image/webp','image/avif')),
  byte_size INTEGER NOT NULL CHECK (byte_size > 0 AND byte_size <= 5242880),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (release_id, asset_id),
  FOREIGN KEY (tenant_id, website_id, release_id)
    REFERENCES website_releases(tenant_id, website_id, id) ON DELETE CASCADE
);

CREATE INDEX idx_release_assets_lookup
  ON website_release_assets(release_id, asset_id);

CREATE TRIGGER website_release_assets_immutable
BEFORE UPDATE ON website_release_assets
BEGIN
  SELECT RAISE(ABORT, 'release asset manifests are immutable');
END;

CREATE TRIGGER website_release_assets_no_delete
BEFORE DELETE ON website_release_assets
BEGIN
  SELECT RAISE(ABORT, 'release asset manifests cannot be deleted');
END;
