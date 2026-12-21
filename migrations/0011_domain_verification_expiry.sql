-- DNS ownership challenges expire so old TXT values cannot remain valid indefinitely.
ALTER TABLE custom_domains ADD COLUMN verification_expires_at TEXT;
