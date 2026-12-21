# EdSprout Website Studio

EdSprout-controlled multi-client website management platform.

**Status: pre-deployment foundation. Not production-ready.** The repository now contains the tenant-aware application, Better Auth integration, owner-managed client onboarding, content and media editors, private previews, immutable releases, rollback, custom-domain verification and a Cloudflare for SaaS provider adapter. Automated tests cover the main authorization and publishing boundaries.

No production D1 database, R2 bucket, Cloudflare SaaS zone, API token, verified email sender or public platform hostname has been connected. Do not deploy the placeholder resource IDs in wrangler.toml.

## Product principles

- One central EdSprout platform serving independent client workspaces.
- Each client's content, users, media and website records are scoped on the server.
- Workspace owner/admin/editor/viewer roles have separate capabilities.
- Platform administration is a separate global privilege, not a client workspace role.
- Clients can edit business information, pages, products/services, brand colours and media.
- Draft preview is private. A release is immutable and must pass image and render checks before activation.
- Owners/admins can restore a previously published release.
- Public custom domains are served only after domain ownership, Cloudflare hostname activation, certificate activation and DNS routing are verified.
- EdSprout-provided website addresses use one shared wildcard host and are enabled only after its DNS and TLS routing are verified.
- The original R2 media bucket remains private.

## Current application features

- Better Auth email/password authentication, email verification and password recovery.
- Staff-controlled client/workspace provisioning. Public self-registration is disabled.
- Tenant-scoped workspace and website APIs.
- Business information, pages, products/services and theme editors.
- Private media upload and library, with release-aware object retention.
- Private website preview with responsive navigation and social icons.
- Immutable numbered releases, owner/admin activation and rollback.
- Custom domain entry, seven-day DNS TXT ownership challenges, Cloudflare for SaaS provisioning and retryable provider cleanup.
- Optional EdSprout-provided website addresses with tenant-scoped allocation and database-enforced hostname uniqueness.
- Public hostname renderer and release-scoped media delivery.
- GitHub Actions tests and SQLite migration checks.

## Planned infrastructure

- Cloudflare Workers: dashboard, API and shared public website renderer.
- Cloudflare D1: application, authentication, tenant and release data.
- Cloudflare R2: private image storage.
- Cloudflare for SaaS: customer custom hostnames and certificate lifecycle.
- Better Auth: self-hosted identity in the Worker.
- Resend: verification, password recovery and invitation email delivery.
- EdSprout-owned base domain: dashboard hostname and optional customer subdomains.

## Repository layout

- public/: responsive website-management dashboard.
- src/: Worker routes, authorization, authentication, content, media, release and domain services.
- migrations/: ordered D1 schema migrations.
- docs/: architecture, security, API and deployment runbooks.
- tests/: automated unit, integration-boundary and schema checks.
- wrangler.toml: Cloudflare Worker configuration template with intentionally unconfigured resource IDs.

## Deployment preflight

Run `npm run preflight` to check the repository's Worker, static asset routing, D1/R2 bindings and ordered migrations. The report also lists live prerequisites that are intentionally not configured yet. Add `-- --strict` to make the command exit unsuccessfully while those deployment blockers remain.

This is an offline repository check only. It does not contact Cloudflare or verify account resources, DNS, certificates, secrets, backups or live routing.

## Deployment sequence

1. Complete the pre-deployment review and CI checks. Use [the staging acceptance checklist](docs/staging-acceptance-checklist.md) as the end-to-end test record and [the backup and recovery plan](docs/backup-and-recovery.md) before approving a pilot.
2. Confirm the EdSprout-owned domain that will host the dashboard and customer subdomains.
3. Create Cloudflare D1 and private R2 resources.
4. Configure the Cloudflare SaaS zone, fallback origin and customer CNAME target.
5. Configure Worker variables and secrets, then deploy a staging environment.
6. Run authentication, email, onboarding, media, publishing, rollback and custom-domain end-to-end tests with synthetic data.
7. Bootstrap the first EdSprout platform operator through the controlled procedure in docs/platform-operator-bootstrap.md.
8. Only after staging passes, approve the first real business test.

Cloudflare has not been connected. The owner will be told explicitly when the project is ready for that setup.

## Security rules

Never commit passwords, API tokens, private keys, production customer data or Cloudflare secrets. Use Cloudflare Worker secrets for sensitive credentials. Do not use real client data during development or testing.
