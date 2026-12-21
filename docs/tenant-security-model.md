# Tenant and platform security model

## Trust boundaries
The browser is untrusted. A tenant ID in a URL is only a requested scope, never proof of access. Every protected request must first establish identity through the configured identity integration, then check an active membership for the requested tenant. Website and content reads and writes include both tenant ID and resource ID in database predicates.

## Roles
- owner: full control of one client workspace.
- admin: manage workspace content and members (member-management API not yet implemented).
- editor: edit website content.
- viewer: read website content.
- platform operator: separate EdSprout-controlled global privilege stored in `platform_operators`. It is never inferred from a client workspace role.

## Platform administration
Platform administration endpoints require both a verified identity and an active platform-operator record. Non-operators receive a non-disclosing 404. Workspace creation validates an existing active owner account and creates the tenant, owner membership, first draft website and audit event in one D1 batch.

There is deliberately no public bootstrap endpoint. After authentication is deployed and the first EdSprout staff account has been created and email-verified, an authorized operator must grant the initial platform-operator record through a controlled D1 administrative operation. The exact account and SQL operation must be confirmed at provisioning time. Never expose a bootstrap token or SQL credential in the browser or repository.

## Isolation requirements
1. Never query client-owned records by resource ID alone.
2. Resolve membership for the authenticated user and requested tenant on every client-workspace request.
3. Return a non-disclosing not-found response when a tenant membership is absent.
4. Use composite tenant/resource foreign keys for content relationships.
5. Never accept user identity or role from request body or custom client headers.
6. Validate authorization again for media reads, writes, previews and publishing.
7. Keep platform-operator privileges separate from client workspace roles.

## Concurrency and audit
Content writes require an expected version. A version mismatch returns HTTP 409 and does not intentionally overwrite the newer state. Successful writes append an audit event in the same D1 batch as content changes. Workspace creation records an audit event in the same batch as its initial records.

## Current limitations
Authentication is deliberately unavailable until a trusted identity-provider adapter is configured. The Worker returns 503 for protected routes in that state. This scaffold is not production-ready; integration tests, transaction semantics, rate limits, CSRF strategy, provider configuration and deployment hardening remain required.

## Membership invitations
Invitations are scoped to one tenant, carry only admin/editor/viewer roles, expire after seven days and store a SHA-256 hash of a cryptographically random 256-bit token. The raw token exists only in trusted server-side code long enough to hand it to the email delivery service; it must never be persisted or logged. The acceptance service requires a verified identity email matching the normalized invitation email, rechecks user and workspace status in the database write batch, and consumes the invitation while creating membership and an audit event in one D1 batch. Existing memberships are not role-upgraded by invitation acceptance. Invitation creation is restricted to active workspace owners/admins, rejects duplicate active invitations and writes the invitation plus audit event in one D1 batch. Its raw token is returned only to trusted server code for immediate email delivery. A separate revocation service permits only active workspace owners/admins to revoke pending invitations and records the action with the state change in one D1 batch. The Resend delivery adapter sends invitation links over HTTPS and escapes untrusted workspace names in HTML. Its API key, sender identity and application URL must be configured as Worker secrets/variables; no credentials are committed. A server-side orchestration service attempts to revoke a newly created invitation if email delivery fails, avoiding a pending link that was not delivered. Email delivery and the public invitation routes are intentionally not enabled until the identity provider exposes verified-email claims, the sender domain is verified, transactional email is configured and rate limiting is in place.


## Authentication subject mapping

The authentication provider's user ID is an external subject. It is not assumed to equal the EdSprout `users.id` primary key. The Worker resolves the verified subject through `users.identity_subject`, checks that the account is active and that its provisioned email matches the verified identity email, then uses the internal `users.id` for every membership, platform-operator and audit check. Unknown, disabled and email-mismatched identities are denied. Linking a Better Auth user to an EdSprout user is a trusted server-side provisioning operation, never a browser-controlled action.
