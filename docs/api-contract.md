# API contract (initial)

All protected routes require a valid session accepted by the configured identity integration, including a server-validated verified email claim. Responses are JSON and use no-store caching.

## Health
- GET /health: public liveness response.

## Identity
- GET /api/me: current verified user.

## Client workspaces
- GET /api/workspaces: returns only active workspaces where the verified user has an active membership.
- GET /api/workspaces/{tenantId}/websites: requires active tenant membership and returns websites belonging to that tenant only.

## Website content
- GET /api/workspaces/{tenantId}/websites/{websiteId}/content: requires active tenant membership and returns website metadata and tenant-scoped content records.
- PUT /api/workspaces/{tenantId}/websites/{websiteId}/content: requires owner, admin or editor role.
  - Body: { "expectedVersion": 1, "content": [{ "key": "site", "value": "{\\"title\\":\\"Example\\"}" }] }
  - Each value is JSON encoded as a string.
  - Returns 409 VERSION_CONFLICT when the supplied version is stale.
  - Uses a per-write token in the same D1 batch to associate content rows and audit records with the successful version update.
  - Rejects duplicate content keys and payloads larger than 1 MB.

## EdSprout platform administration
These endpoints require an active record in `platform_operators`. Client workspace owner/admin roles do not grant this privilege.
- GET /api/platform/workspaces: returns workspace summaries with website and member counts.
- POST /api/platform/workspaces: creates a client workspace, its first owner membership, its first draft website and an audit event in one D1 batch.
  - Body: { "name": "Client Name", "slug": "client-name", "ownerUserId": "existing-user-id", "websiteName": "Main Website", "websiteSlug": "main-website" }
  - The owner must already exist as an active user. Account invitations and user creation are not yet implemented.
  - Workspace and website slugs must be lowercase letters/numbers separated by single hyphens, with a maximum of 60 characters.
  - Returns 201 with the created workspace and website.
- There is no public platform-operator bootstrap endpoint. Initial operator access is granted through a controlled administrative database operation after authentication is deployed.

## Status codes
400 invalid input; 401 unauthenticated; 403 insufficient role; 404 resource, workspace or inaccessible platform route not found; 409 version conflict or workspace creation conflict; 503 identity integration not configured.

## Membership invitation implementation status
The database includes tenant-scoped invitation records with hashed tokens, seven-day expiry, accepted/revoked state and a database role constraint. Server-side token generation and verified-email eligibility helpers are implemented and tested. The acceptance service checks the verified email against the invitation, revalidates user/workspace state in the write batch, creates membership, consumes the invitation and writes an audit event together. Existing memberships are not silently upgraded by accepting an invitation. A separate revocation service permits only active workspace owners/admins to revoke pending invitations and records the action in the same D1 batch. Invitation creation is also restricted to active workspace owners/admins, rejects duplicate active invitations, and writes the invitation plus audit event in one D1 batch. Its raw token is returned only to trusted server code for immediate email delivery. A Resend HTTP API adapter now builds an HTTPS acceptance link, escapes workspace text for HTML and keeps provider errors from leaking sensitive response details. Delivery requires RESEND_API_KEY, MAIL_FROM and APP_BASE_URL configuration; these are not configured yet. A server-side orchestration service sends the email after issuance and attempts to revoke the invitation if delivery fails. No invitation creation, acceptance or revocation HTTP endpoint is exposed yet; public routes depend on live verified-email authentication, rate limiting and transactional email delivery.
