# Tenant security model

## Trust boundaries

The browser is untrusted. A tenant ID in a URL is only a requested scope, never proof of access. Every protected request must first establish identity through the configured identity integration, then check an active membership for the requested tenant. Website and content reads and writes include both tenant ID and resource ID in database predicates.

## Roles

- owner: full workspace control.
- admin: manage workspace content and members (member-management API not yet implemented).
- editor: edit website content.
- viewer: read website content.

## Isolation requirements

1. Never query client-owned records by resource ID alone.
2. Resolve membership for the authenticated user and requested tenant on every request.
3. Return a non-disclosing not-found response when a tenant membership is absent.
4. Use composite tenant/resource foreign keys for content relationships.
5. Never accept user identity or role from request body or custom client headers.
6. Validate authorization again for media reads, writes, previews and publishing.
7. Keep platform-operator privileges separate from client workspace roles.

## Concurrency and audit

Content writes require an expected version. A version mismatch returns HTTP 409 and does not intentionally overwrite the newer state. Successful writes append an audit event in the same D1 batch as content changes.

## Current limitations

Authentication is deliberately unavailable until a trusted identity-provider adapter is configured. The Worker returns 503 for protected routes in that state. This scaffold is not production-ready; integration tests, transaction semantics, rate limits, CSRF strategy, provider selection and deployment hardening remain required.
