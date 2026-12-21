-- A domain enters removal state before its provider hostname is deleted.
-- Public routing and refresh operations must fail closed while cleanup is pending.
ALTER TABLE custom_domains ADD COLUMN removal_requested_at TEXT;
CREATE INDEX idx_custom_domains_removal_pending
  ON custom_domains(removal_requested_at)
  WHERE removal_requested_at IS NOT NULL;
