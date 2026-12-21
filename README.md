# EdSprout Website Studio

EdSprout-controlled multi-client website management platform.

**Status: foundation stage. Not production-ready.** The first milestone establishes the project structure, architecture and security boundaries. Live authentication, persistent editing, media uploads and publishing will be implemented and tested in later milestones.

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

- `migrations/`: D1 schema migrations.
- `src/`: Worker API and security boundaries.
- `docs/`: architecture, security and API decisions.
- `tests/`: automated checks.

## Development sequence

1. Review and harden schema and tenant isolation.
2. Select and integrate a managed identity provider.
3. Implement authenticated workspace and content APIs.
4. Add conflict-safe editing, audit history and media authorization.
5. Connect the dashboard UI to the API.
6. Add isolated website publishing and rollback.
7. Provision Cloudflare resources only after the account owner authorizes the connection.

## Security

Never commit passwords, API tokens, private keys, production customer data or Cloudflare secrets. Store deployment credentials in platform secret storage.
