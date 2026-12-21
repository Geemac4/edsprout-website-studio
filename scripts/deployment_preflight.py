#!/usr/bin/env python3
"""Offline deployment preflight for the EdSprout Worker template.

This checks repository configuration only. It cannot verify Cloudflare resources,
DNS, certificates, account permissions, or Worker secrets.
"""
import argparse
import re
import sys
import tomllib
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CONFIG = ROOT / "wrangler.toml"
REQUIRED_WORKER_VARS = (
    "APP_BASE_URL",
    "MAIL_FROM",
    "CLOUDFLARE_ZONE_ID",
    "CLOUDFLARE_SAAS_TARGET",
)
REQUIRED_SECRET_NAMES = (
    "BETTER_AUTH_SECRET",
    "RESEND_API_KEY",
    "CLOUDFLARE_API_TOKEN",
)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--strict",
        action="store_true",
        help="return exit code 1 when live deployment prerequisites are still missing",
    )
    args = parser.parse_args()

    errors = []
    blockers = []
    config = tomllib.loads(CONFIG.read_text())

    worker = config.get("main")
    if not worker or not (ROOT / worker).is_file():
        errors.append(f"Worker entry point is missing: {worker!r}")

    assets = config.get("assets", {})
    assets_dir = assets.get("directory")
    if not assets_dir or not (ROOT / assets_dir).is_dir():
        errors.append(f"Static assets directory is missing: {assets_dir!r}")
    if assets.get("binding") != "ASSETS":
        errors.append("Static assets binding must be named ASSETS.")
    if assets.get("run_worker_first") is not True:
        errors.append("assets.run_worker_first must be true for hostname checks.")

    d1 = config.get("d1_databases", [])
    if len(d1) != 1 or d1[0].get("binding") != "DB":
        errors.append("Exactly one D1 database binding named DB is required.")
    else:
        migrations_dir = d1[0].get("migrations_dir")
        if not migrations_dir or not (ROOT / migrations_dir).is_dir():
            errors.append(f"D1 migrations directory is missing: {migrations_dir!r}")
        else:
            migration_files = sorted((ROOT / migrations_dir).glob("*.sql"))
            prefixes = []
            for path in migration_files:
                match = re.match(r"^(\\d{4})_[a-z0-9_]+\\.sql$", path.name)
                if not match:
                    errors.append(f"Migration filename does not use the ordered four-digit format: {path.name}")
                else:
                    prefixes.append(int(match.group(1)))
            if not migration_files:
                errors.append("No SQL migrations were found.")
            if prefixes and prefixes != list(range(1, len(prefixes) + 1)):
                errors.append("Migration numbers must be unique, ordered and contiguous from 0001.")

        database_id = d1[0].get("database_id", "")
        if not database_id or "REPLACE_AFTER_PROVISIONING" in database_id:
            blockers.append("Create the D1 database and replace its placeholder database_id.")

    r2 = config.get("r2_buckets", [])
    if len(r2) != 1 or r2[0].get("binding") != "MEDIA":
        errors.append("Exactly one R2 media binding named MEDIA is required.")
    elif not r2[0].get("bucket_name") or "REPLACE_AFTER_PROVISIONING" in r2[0]["bucket_name"]:
        blockers.append("Create the private R2 bucket and replace its placeholder bucket_name.")

    variables = config.get("vars", {})
    for name in REQUIRED_WORKER_VARS:
        if not variables.get(name):
            blockers.append(f"Configure the Worker variable {name}.")

    if not config.get("name"):
        errors.append("A Worker name is required.")

    print("EdSprout deployment preflight")
    print("=============================")
    if errors:
        print("Repository configuration: FAIL")
        for item in errors:
            print(f"  - {item}")
    else:
        print(f"Repository configuration: PASS ({len(prefixes) if d1 and d1[0].get('migrations_dir') else 0} ordered migrations found)")

    print("\nLive deployment prerequisites:")
    if blockers:
        print("  BLOCKED")
        for item in blockers:
            print(f"  - {item}")
    else:
        print("  Repository placeholders and required variables are configured.")

    print("\nMust be verified in Cloudflare before staging:")
    print("  - Account resources, D1 migrations and private R2 access.")
    print("  - Worker secrets: " + ", ".join(REQUIRED_SECRET_NAMES) + ".")
    print("  - EdSprout-controlled domain, DNS, HTTPS and Cloudflare for SaaS.")
    print("  - Edge rate limits, backups, monitoring and recovery procedure.")
    print("\nThis offline check does not contact Cloudflare and does not deploy anything.")

    if errors:
        return 1
    if args.strict and blockers:
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
