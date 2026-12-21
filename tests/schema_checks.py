import sqlite3
import tomllib
from pathlib import Path


# The Worker must validate hostnames before Cloudflare serves any matching static asset.
wrangler = tomllib.loads(Path("wrangler.toml").read_text())
assert wrangler["assets"].get("run_worker_first") is True, "Static assets must run through Worker hostname/security checks first"

db = sqlite3.connect(":memory:")
db.execute("PRAGMA foreign_keys = ON")
for migration in sorted(Path("migrations").glob("*.sql")):
    db.executescript(migration.read_text())

tables = {row[0] for row in db.execute("SELECT name FROM sqlite_master WHERE type='table'")}
expected = {"tenants", "users", "memberships", "websites", "site_content", "audit_events", "platform_operators", "membership_invitations", "media_assets", "auth_users", "auth_sessions", "auth_accounts", "auth_verifications", "rateLimit", "custom_domains", "website_subdomains", "website_releases", "website_release_assets"}
assert expected <= tables

cols = {row[1] for row in db.execute("PRAGMA table_info(site_content)")}
assert {"tenant_id", "website_id", "content_key", "content_json", "updated_by"} <= cols
website_cols = {row[1] for row in db.execute("PRAGMA table_info(websites)")}
assert {"last_write_id", "current_release_id"} <= website_cols

invite_cols = {row[1] for row in db.execute("PRAGMA table_info(membership_invitations)")}
assert {"tenant_id", "email_normalized", "role", "token_hash", "expires_at", "accepted_at", "revoked_at"} <= invite_cols

db.execute("INSERT INTO tenants (id,name,slug) VALUES ('tenant-a','Client A','client-a'),('tenant-b','Client B','client-b')")
db.execute("INSERT INTO users (id,identity_subject,email,display_name) VALUES ('user-a','identity-a','a@example.test','A'),('operator-a','identity-operator','operator@example.test','Operator')")
db.execute("INSERT INTO memberships (tenant_id,user_id,role) VALUES ('tenant-a','user-a','owner')")
db.execute("INSERT INTO websites (id,tenant_id,name,slug) VALUES ('site-a','tenant-a','Site A','site-a')")
db.execute("INSERT INTO platform_operators (user_id, status) VALUES ('operator-a','active')")

# Platform operators are global identities, separate from tenant membership roles.
assert db.execute("SELECT COUNT(*) FROM platform_operators WHERE user_id='operator-a'").fetchone()[0] == 1
assert db.execute("SELECT COUNT(*) FROM platform_operators WHERE user_id='user-a'").fetchone()[0] == 0

try:
    db.execute("INSERT INTO site_content (tenant_id,website_id,content_key,content_json,updated_by) VALUES ('tenant-b','site-a','site','{}','user-a')")
    raise AssertionError("Cross-tenant content reference was accepted")
except sqlite3.IntegrityError:
    pass

try:
    db.execute("INSERT INTO memberships (tenant_id,user_id,role) VALUES ('tenant-b','user-a','superuser')")
    raise AssertionError("Unknown membership role was accepted")
except sqlite3.IntegrityError:
    pass

db.execute("INSERT INTO websites (id,tenant_id,name,slug) VALUES ('site-b','tenant-b','Site B','site-a')")
try:
    db.execute("INSERT INTO websites (id,tenant_id,name,slug) VALUES ('site-a2','tenant-a','Duplicate','site-a')")
    raise AssertionError("Duplicate tenant-local slug was accepted")
except sqlite3.IntegrityError:
    pass

db.execute("INSERT INTO membership_invitations (id, tenant_id, email_normalized, role, token_hash, invited_by, expires_at) VALUES ('invite-a','tenant-a','editor@example.test','editor','hash-a','operator-a','2027-01-01T00:00:00Z')")
try:
    db.execute("INSERT INTO membership_invitations (id, tenant_id, email_normalized, role, token_hash, invited_by, expires_at) VALUES ('invite-b','tenant-a','owner@example.test','owner','hash-b','operator-a','2027-01-01T00:00:00Z')")
    raise AssertionError("Owner role invitation was accepted")
except sqlite3.IntegrityError:
    pass


release_cols = {row[1] for row in db.execute("PRAGMA table_info(website_releases)")}
assert {"tenant_id", "website_id", "release_number", "content_version", "snapshot_json", "status", "created_by"} <= release_cols
db.execute("INSERT INTO website_releases (id,tenant_id,website_id,release_number,content_version,snapshot_json,created_by) VALUES ('release-a','tenant-a','site-a',1,1,'{}','user-a')")
db.execute("UPDATE websites SET current_release_id='release-a' WHERE id='site-a' AND tenant_id='tenant-a'")
try:
    db.execute("UPDATE websites SET current_release_id='release-a' WHERE id='site-b' AND tenant_id='tenant-b'")
    raise AssertionError("A website was allowed to point at another tenant's release")
except sqlite3.IntegrityError:
    pass
release_asset_cols = {row[1] for row in db.execute("PRAGMA table_info(website_release_assets)")}
assert {"tenant_id", "website_id", "release_id", "asset_id", "storage_key", "mime_type", "byte_size"} <= release_asset_cols
db.execute("INSERT INTO website_release_assets (id,tenant_id,website_id,release_id,asset_id,storage_key,mime_type,byte_size) VALUES ('release-asset-a','tenant-a','site-a','release-a','media-a','tenant/tenant-a/website/site-a/random-a','image/png',1024)")
try:
    db.execute("UPDATE website_release_assets SET storage_key='changed' WHERE id='release-asset-a'")
    raise AssertionError("A release media manifest was mutable")
except sqlite3.IntegrityError:
    pass
try:
    db.execute("DELETE FROM website_release_assets WHERE id='release-asset-a'")
    raise AssertionError("A release media manifest was deletable")
except sqlite3.IntegrityError:
    pass

try:
    db.execute("UPDATE website_releases SET snapshot_json='{\"changed\":true}' WHERE id='release-a'")
    raise AssertionError("Release snapshot was mutable")
except sqlite3.IntegrityError:
    pass
try:
    db.execute("DELETE FROM website_releases WHERE id='release-a'")
    raise AssertionError("Release history was deletable")
except sqlite3.IntegrityError:
    pass

print("Schema, platform-operator separation, invitation constraints and tenant-isolation checks passed.")

media_cols = {row[1] for row in db.execute("PRAGMA table_info(media_assets)")}
assert {"tenant_id", "website_id", "storage_key", "mime_type", "byte_size", "created_by", "deleted_at"} <= media_cols

db.execute("INSERT INTO media_assets (id,tenant_id,website_id,storage_key,original_name,mime_type,byte_size,created_by) VALUES ('media-a','tenant-a','site-a','tenant-a/site-a/random-a','photo.png','image/png',1024,'user-a')")
try:
    db.execute("INSERT INTO media_assets (id,tenant_id,website_id,storage_key,original_name,mime_type,byte_size,created_by) VALUES ('media-cross','tenant-b','site-a','tenant-b/site-a/random-b','photo.png','image/png',1024,'user-a')")
    raise AssertionError("Cross-tenant media reference was accepted")
except sqlite3.IntegrityError:
    pass

for mime, size in [("image/svg+xml", 100), ("image/png", 5242881)]:
    try:
        db.execute("INSERT INTO media_assets (id,tenant_id,website_id,storage_key,original_name,mime_type,byte_size,created_by) VALUES (?,?,?,?,?,?,?,?)", (f"invalid-{size}", "tenant-a", "site-a", f"invalid/{size}", "x", mime, size, "user-a"))
        raise AssertionError("Invalid media metadata was accepted")
    except sqlite3.IntegrityError:
        pass


# Better Auth's generated core schema is installed under EdSprout-specific names.
auth_user_cols = {row[1] for row in db.execute("PRAGMA table_info(auth_users)")}
assert {"id", "name", "email", "emailVerified", "image", "createdAt", "updatedAt", "role", "banned", "banReason", "banExpires"} <= auth_user_cols
auth_session_cols = {row[1] for row in db.execute("PRAGMA table_info(auth_sessions)")}
assert {"id", "userId", "token", "expiresAt", "ipAddress", "userAgent", "impersonatedBy"} <= auth_session_cols
auth_account_cols = {row[1] for row in db.execute("PRAGMA table_info(auth_accounts)")}
assert {"id", "userId", "accountId", "providerId", "password"} <= auth_account_cols
rate_limit_cols = {row[1] for row in db.execute('PRAGMA table_info("rateLimit")')}
assert {"id", "key", "count", "lastRequest"} <= rate_limit_cols
rate_limit_indexes = db.execute('PRAGMA index_list("rateLimit")').fetchall()
assert any(index[2] == 1 for index in rate_limit_indexes), "Rate-limit keys must be unique"

auth_verification_cols = {row[1] for row in db.execute("PRAGMA table_info(auth_verifications)")}
assert {"id", "identifier", "value", "expiresAt"} <= auth_verification_cols

db.execute("INSERT INTO auth_users (id,name,email,emailVerified,createdAt,updatedAt) VALUES ('auth-a','Client A','a@example.test',1,'2026-12-21','2026-12-21')")
db.execute("INSERT INTO users (id,identity_subject,email,display_name) VALUES ('auth-principal-a','auth-a','A@EXAMPLE.TEST','Client A')")
mapped = db.execute("SELECT u.id FROM users u JOIN auth_users a ON a.id = u.identity_subject WHERE u.status = 'active' AND a.emailVerified = 1 AND lower(trim(u.email)) = lower(trim(a.email)) AND a.id = 'auth-a'").fetchone()
assert mapped == ("auth-principal-a",)
db.execute("INSERT INTO auth_sessions (id,expiresAt,token,createdAt,updatedAt,userId) VALUES ('session-a','2027-01-01','token-a','2026-12-21','2026-12-21','auth-a')")
db.execute("INSERT INTO auth_accounts (id,accountId,providerId,userId,password,createdAt,updatedAt) VALUES ('account-a','auth-a','credential','auth-a','hashed-password','2026-12-21','2026-12-21')")
db.execute("INSERT INTO auth_verifications (id,identifier,value,expiresAt,createdAt,updatedAt) VALUES ('verify-a','a@example.test','hashed-token','2027-01-01','2026-12-21','2026-12-21')")
try:
    db.execute("INSERT INTO auth_sessions (id,expiresAt,token,createdAt,updatedAt,userId) VALUES ('orphan-session','2027-01-01','token-orphan','2026-12-21','2026-12-21','missing-auth-user')")
    raise AssertionError("Orphan Better Auth session was accepted")
except sqlite3.IntegrityError:
    pass


domain_cols = {row[1] for row in db.execute("PRAGMA table_info(custom_domains)")}
assert {"tenant_id", "website_id", "hostname", "status", "verification_token_hash", "provider_hostname_id", "certificate_status", "is_primary", "created_by", "verification_expires_at", "provider_hostname_status", "provider_validation_json", "provider_ownership_json", "provider_cname_target", "provider_checked_at", "removal_requested_at"} <= domain_cols

db.execute("INSERT INTO custom_domains (id,tenant_id,website_id,hostname,verification_token_hash,created_by) VALUES ('domain-a','tenant-a','site-a','www.client-a.example','hash-a','user-a')")
try:
    db.execute("INSERT INTO custom_domains (id,tenant_id,website_id,hostname,verification_token_hash,created_by) VALUES ('domain-b','tenant-b','site-b','WWW.CLIENT-A.EXAMPLE','hash-b','user-a')")
    raise AssertionError("A hostname was allowed to be claimed by two websites")
except sqlite3.IntegrityError:
    pass

db.execute("UPDATE custom_domains SET status='pending_provider', verified_at='2026-12-21T00:00:00Z', provider_hostname_id='cf-host-a' WHERE id='domain-a'")
db.execute("UPDATE custom_domains SET status='active', certificate_status='active', activated_at='2026-12-21T00:01:00Z', is_primary=1 WHERE id='domain-a'")
try:
    db.execute("INSERT INTO custom_domains (id,tenant_id,website_id,hostname,verification_token_hash,created_by,status,verified_at,activated_at,certificate_status,is_primary) VALUES ('domain-a2','tenant-a','site-a','shop.client-a.example','hash-a2','user-a','active','2026-12-21','2026-12-21','active',1)")
    raise AssertionError("A website was allowed two active primary domains")
except sqlite3.IntegrityError:
    pass

try:
    db.execute("INSERT INTO custom_domains (id,tenant_id,website_id,hostname,verification_token_hash,created_by,status) VALUES ('domain-cross','tenant-b','site-a','cross.example.test','hash-cross','user-a','pending_verification')")
    raise AssertionError("Cross-tenant website domain association was accepted")
except sqlite3.IntegrityError:
    pass


subdomain_cols = {row[1] for row in db.execute("PRAGMA table_info(website_subdomains)")}
assert {"tenant_id", "website_id", "slug", "hostname", "status", "created_by", "created_at", "updated_at"} <= subdomain_cols
db.execute("INSERT INTO website_subdomains (id,tenant_id,website_id,slug,hostname,created_by) VALUES ('subdomain-a','tenant-a','site-a','client-a','client-a.sites.edsprout.test','user-a')")
try:
    db.execute("INSERT INTO custom_domains (id,tenant_id,website_id,hostname,verification_token_hash,created_by) VALUES ('domain-subdomain-conflict','tenant-b','site-b','client-a.sites.edsprout.test','hash-subdomain','user-a')")
    raise AssertionError("A custom domain was allowed to claim an EdSprout subdomain")
except sqlite3.IntegrityError:
    pass
try:
    db.execute("INSERT INTO website_subdomains (id,tenant_id,website_id,slug,hostname,created_by) VALUES ('subdomain-custom-conflict','tenant-b','site-b','www-client-a','www.client-a.example','user-a')")
    raise AssertionError("An EdSprout subdomain was allowed to claim a custom domain")
except sqlite3.IntegrityError:
    pass
try:
    db.execute("INSERT INTO website_subdomains (id,tenant_id,website_id,slug,hostname,created_by) VALUES ('subdomain-duplicate-site','tenant-a','site-a','another','another.sites.edsprout.test','user-a')")
    raise AssertionError("A website was allowed multiple EdSprout subdomains")
except sqlite3.IntegrityError:
    pass

print("EdSprout subdomain ownership and cross-registry hostname uniqueness checks passed.")

print("Media tenant isolation and storage metadata constraints passed.")
