-- Store only the public DNS validation instructions and provider state needed
-- to finish Cloudflare for SaaS hostname onboarding.
ALTER TABLE custom_domains ADD COLUMN provider_hostname_status TEXT;
ALTER TABLE custom_domains ADD COLUMN provider_validation_json TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(provider_validation_json));
ALTER TABLE custom_domains ADD COLUMN provider_ownership_json TEXT CHECK (provider_ownership_json IS NULL OR json_valid(provider_ownership_json));
ALTER TABLE custom_domains ADD COLUMN provider_cname_target TEXT;
ALTER TABLE custom_domains ADD COLUMN provider_checked_at TEXT;
