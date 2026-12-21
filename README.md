# EdSprout Website Studio

EdSprout-controlled multi-client website management platform.

**Status: foundation stage. Not production-ready.** The repository includes a responsive dashboard shell, tenant-scoped workspace and website APIs, a separate platform-operator permission model, initial workspace provisioning API, D1 schema migrations and automated security checks. Live authentication, persistent browser-based content editing, media uploads and publishing are not yet enabled.

## Product principles
- One central EdSprout platform serving independent client workspaces.
- Every client-owned record is scoped to a tenant on the server.
- A client can access only websites and content covered by their membership.
- Platform administration is a separate global privilege, not a client workspace role.
- Concurrent edits use version checks to prevent silent overwrites.
- Authentication and authorization fail closed. No demo credentials or hard-coded secrets.
- Client websites remain separate deployments from the management application.

## Planned infrastructure
- Cloudflare Workers: API and application runtime.
- Cloudflare D1: tenant-aware relational data.
- Cloudflare R2: media storage.
- Better Auth: planned self-hosted identity, subject to exact-version schema generation and integration tests.
- Transactional email provider: required for verification and password recovery.
- Cloudflare Pages initially: independent client website deployments.

## Repository layout
- `public/`: responsive workspace dashboard.
- `migrations/`: D1 schema migrations.
- `src/`: Worker API and security boundaries.
- `docs/`: architecture, security and API decisions.
- `tests/`: automated checks.

## Development sequence
1. [In progress] Tenant-aware schema, API boundaries, dashboard and platform administration foundation.
2. Integrate authentication and secure first-operator bootstrap.
3. [In progress] Invitation schema and secure token primitives; complete delivery, acceptance and member management after authentication and email are configured.
4. Complete authenticated content editing, audit history and media authorization.
5. Add isolated website publishing and rollback.
6. Provision Cloudflare resources only after the account owner authorizes the connection.

## Security
Never commit passwords, API tokens, private keys, production customer data or Cloudflare secrets. Store deployment credentials in platform secret storage.
