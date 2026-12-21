import sqlite3
from pathlib import Path

db = sqlite3.connect(":memory:")
db.execute("PRAGMA foreign_keys = ON")
for migration in sorted(Path("migrations").glob("*.sql")):
    db.executescript(migration.read_text())

tables = {row[0] for row in db.execute("SELECT name FROM sqlite_master WHERE type='table'")}
expected = {"tenants", "users", "memberships", "websites", "site_content", "audit_events"}
assert expected <= tables

cols = {row[1] for row in db.execute("PRAGMA table_info(site_content)")}
assert {"tenant_id", "website_id", "content_key", "content_json", "updated_by"} <= cols
website_cols = {row[1] for row in db.execute("PRAGMA table_info(websites)")}
assert "last_write_id" in website_cols

# Seed two independent client tenants and one user.
db.execute("INSERT INTO tenants (id,name,slug) VALUES ('tenant-a','Client A','client-a'),('tenant-b','Client B','client-b')")
db.execute("INSERT INTO users (id,identity_subject,email,display_name) VALUES ('user-a','identity-a','a@example.test','A')")
db.execute("INSERT INTO memberships (tenant_id,user_id,role) VALUES ('tenant-a','user-a','owner')")
db.execute("INSERT INTO websites (id,tenant_id,name,slug) VALUES ('site-a','tenant-a','Site A','site-a')")

# The composite foreign key prevents tenant B content from pointing at tenant A's website.
try:
    db.execute("INSERT INTO site_content (tenant_id,website_id,content_key,content_json,updated_by) VALUES ('tenant-b','site-a','site','{}','user-a')")
    raise AssertionError("Cross-tenant content reference was accepted")
except sqlite3.IntegrityError:
    pass

# Membership role constraints reject unknown roles.
try:
    db.execute("INSERT INTO memberships (tenant_id,user_id,role) VALUES ('tenant-b','user-a','superuser')")
    raise AssertionError("Unknown membership role was accepted")
except sqlite3.IntegrityError:
    pass

# Tenant-local website slugs are unique.
db.execute("INSERT INTO websites (id,tenant_id,name,slug) VALUES ('site-b','tenant-b','Site B','site-a')")
try:
    db.execute("INSERT INTO websites (id,tenant_id,name,slug) VALUES ('site-a2','tenant-a','Duplicate','site-a')")
    raise AssertionError("Duplicate tenant-local slug was accepted")
except sqlite3.IntegrityError:
    pass

print("Schema and tenant-isolation checks passed.")
