# EdSprout Website Studio

EdSprout-controlled multi-client website management platform.

**Status: foundation stage. Not production-ready.** The repository now includes a responsive dashboard shell, tenant-scoped workspace and website discovery APIs, D1 schema migrations, and initial automated security checks. Live authentication, persistent content editing, media uploads and publishing are not yet enabled.

## Product principles

- One central EdSprout platform serving independent client workspaces.
- Every client-owned record is scoped to a tenant on the server.
- A client can access only websites and content covered by their membership.
- Concurrent edits use version checks to prevent silent overwrites.
- Authentication and authorization fail closed. No demo credentials or hard-coded secrets.
- Client websites remain separate deployments from the management application.

## Planned infrastructure

- Cloudflare Workers: API and application runtime.
- Cloudflare D1: tenant-aware relational data.
- Cloudflare R2: media storage.
- Managed identity provider: authentication, password recovery and session lifecycle.
- Cloudflare Pages initially: independent client website deployments.

## Repository layout

- `public/`: responsive workspace dashboard.
- `migrations/`: D1 schema migrations.
- `src/`: Worker API and security boundaries.
- `docs/`: architecture, security and API decisions.
- `tests/`: automated checks.

## Development sequence

1. [In progress] Establish tenant-aware schema, API boundaries and dashboard shell.
2. Select and integrate a managed identity provider.
3. Implement EdSprout platform administration and client onboarding.
4. Complete authenticated content editing, audit history and media authorization.
5. Add isolated website publishing and rollback.
6. Provision Cloudflare resources only after the account owner authorizes the connection.

## Security

Never commit passwords, API tokens, private keys, production customer data or Cloudflare secrets. Store deployment credentials in platform secret storage.
