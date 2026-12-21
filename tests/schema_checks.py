import sqlite3
from pathlib import Path

db = sqlite3.connect(":memory:")
db.execute("PRAGMA foreign_keys = ON")
for migration in sorted(Path("migrations").glob("*.sql")):
    db.executescript(migration.read_text())

tables = {row[0] for row in db.execute("SELECT name FROM sqlite_master WHERE type='table'")}
expected = {"tenants", "users", "memberships", "websites", "site_content", "audit_events", "platform_operators", "membership_invitations", "media_assets", "auth_users", "auth_sessions", "auth_accounts", "auth_verifications"}
assert expected <= tables

cols = {row[1] for row in db.execute("PRAGMA table_info(site_content)")}
assert {"tenant_id", "website_id", "content_key", "content_json", "updated_by"} <= cols
website_cols = {row[1] for row in db.execute("PRAGMA table_info(websites)")}
assert "last_write_id" in website_cols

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

print("Media tenant isolation and storage metadata constraints passed.")
