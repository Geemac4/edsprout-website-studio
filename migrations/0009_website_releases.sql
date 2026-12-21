-- Immutable content snapshots used as the source for preview and publication.
ALTER TABLE websites ADD COLUMN current_release_id TEXT;

CREATE TABLE website_releases (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  website_id TEXT NOT NULL,
  release_number INTEGER NOT NULL CHECK (release_number > 0),
  content_version INTEGER NOT NULL CHECK (content_version > 0),
  snapshot_json TEXT NOT NULL CHECK (json_valid(snapshot_json) AND length(snapshot_json) <= 1000000),
  status TEXT NOT NULL DEFAULT 'prepared' CHECK (status IN ('prepared','active','superseded')),
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  activated_at TEXT,
  UNIQUE (tenant_id, website_id, release_number),
  UNIQUE (tenant_id, website_id, id),
  FOREIGN KEY (tenant_id, website_id) REFERENCES websites(tenant_id, id) ON DELETE CASCADE
);

CREATE INDEX idx_website_releases_history
  ON website_releases(tenant_id, website_id, release_number DESC);

CREATE TRIGGER website_current_release_must_match
BEFORE UPDATE OF current_release_id ON websites
WHEN NEW.current_release_id IS NOT NULL
BEGIN
  SELECT CASE WHEN NOT EXISTS (
    SELECT 1 FROM website_releases r
    WHERE r.id = NEW.current_release_id
      AND r.tenant_id = NEW.tenant_id
      AND r.website_id = NEW.id
  ) THEN RAISE(ABORT, 'current release must belong to this website') END;
END;

CREATE TRIGGER website_release_snapshot_immutable
BEFORE UPDATE OF tenant_id, website_id, release_number, content_version,
  snapshot_json, created_by, created_at ON website_releases
BEGIN
  SELECT RAISE(ABORT, 'release snapshots are immutable');
END;

CREATE TRIGGER website_release_no_delete
BEFORE DELETE ON website_releases
BEGIN
  SELECT RAISE(ABORT, 'release history cannot be deleted');
END;
