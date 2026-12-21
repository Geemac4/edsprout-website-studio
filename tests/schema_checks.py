import sqlite3
from pathlib import Path

db = sqlite3.connect(":memory:")
db.executescript(Path("migrations/0001_initial_schema.sql").read_text())
tables = {row[0] for row in db.execute("SELECT name FROM sqlite_master WHERE type='table'")}
expected = {"tenants", "users", "memberships", "websites", "site_content", "audit_events"}
assert expected <= tables
cols = {row[1] for row in db.execute("PRAGMA table_info(site_content)")}
assert {"tenant_id", "website_id", "content_key", "content_json"} <= cols
print("Schema smoke checks passed.")
