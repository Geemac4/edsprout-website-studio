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
- POST /api/platform/clients: creates a Better Auth login, links it to an EdSprout user principal, creates the client's workspace, owner membership, first draft website and audit event, then requests an email-verification message.
  - Body: { "displayName": "Client Name", "email": "owner@example.com", "workspaceName": "Client Workspace", "workspaceSlug": "client-workspace", "websiteName": "Main Website", "websiteSlug": "main-website" }
  - Public registration remains disabled. Only an active platform operator can call this route; the operator's authenticated Better Auth session is forwarded to the restricted account-creation API.
  - The generated initial credential is never returned. The client must verify their email, then use Forgot password to set a private password.
  - The Better Auth identity is created before the EdSprout D1 batch. If the batch fails, the response is 503 CLIENT_RECORDS_PENDING; a retry reuses the unlinked auth identity and completes the EdSprout records.
  - Returns 201 with the client, workspace, draft website and whether the verification-email request was accepted.
  - Workspace and website slugs must be lowercase letters/numbers separated by single hyphens, with a maximum of 60 characters.
- POST /api/platform/workspaces: legacy staff route that creates a workspace for an already-provisioned owner. Prefer /api/platform/clients for new client onboarding.
- There is no public platform-operator bootstrap endpoint. Initial operator access is granted through a controlled administrative database operation after authentication is deployed.

## Website media
- GET /api/workspaces/{tenantId}/websites/{websiteId}/media: lists only media belonging to the selected website.
- POST /api/workspaces/{tenantId}/websites/{websiteId}/media: owner/admin/editor only; accepts bounded image uploads to private R2.
- GET /api/workspaces/{tenantId}/websites/{websiteId}/media/{assetId}: authenticated private media access.
- DELETE /api/workspaces/{tenantId}/websites/{websiteId}/media/{assetId}: owner/admin/editor only; release-referenced image objects are retained until no longer needed.

## Website preview and releases
- GET /api/workspaces/{tenantId}/websites/{websiteId}/preview: authenticated private draft preview.
- GET /api/workspaces/{tenantId}/websites/{websiteId}/releases: lists the website's release history.
- POST /api/workspaces/{tenantId}/websites/{websiteId}/releases: owner/admin/editor; creates an immutable numbered snapshot and media manifest using the current content version.
- POST /api/workspaces/{tenantId}/websites/{websiteId}/releases/{releaseId}/activate: owner/admin; verifies snapshot, images and renderer before activating the release. A public hostname is still required for visitors to reach it. A superseded release can be restored through this same guarded endpoint.

## Custom website domains
- GET /api/workspaces/{tenantId}/websites/{websiteId}/domains: lists the website's domains. Provider DNS details are returned only to owners/admins.
- POST /api/workspaces/{tenantId}/websites/{websiteId}/domains: owner/admin; reserves a hostname and returns a one-time EdSprout TXT ownership challenge. Challenges expire after seven days and only the token hash is stored.
- POST /api/workspaces/{tenantId}/websites/{websiteId}/domains/{domainId}/verify: owner/admin; checks the TXT record and advances a valid challenge to pending_provider. This proves ownership only; it does not connect the hosting provider or make the domain live.
- POST /api/workspaces/{tenantId}/websites/{websiteId}/domains/{domainId}/provision: owner/admin; creates or safely reuses the Cloudflare for SaaS custom hostname and stores public certificate/hostname DNS instructions. Requires CLOUDFLARE_API_TOKEN, CLOUDFLARE_ZONE_ID and CLOUDFLARE_SAAS_TARGET.
- POST /api/workspaces/{tenantId}/websites/{websiteId}/domains/{domainId}/refresh: owner/admin; refreshes provider hostname and certificate state, then activates the domain only when both provider states are active and the CNAME points to the configured SaaS target.
- DELETE /api/workspaces/{tenantId}/websites/{websiteId}/domains/{domainId}: owner/admin; removes a pending DNS challenge, or starts fail-closed provider cleanup for a connected hostname. Public routing is disabled before Cloudflare deletes the custom hostname and issued certificate. If provider cleanup is unavailable, the hostname remains reserved and offline until the owner retries.

## EdSprout-provided website addresses
- GET /api/workspaces/{tenantId}/websites/{websiteId}/subdomain: any active workspace member can view the address and whether EdSprout wildcard hosting is enabled.
- POST /api/workspaces/{tenantId}/websites/{websiteId}/subdomain: owner/admin; reserves or changes the website's single EdSprout-provided hostname. The server validates the label, enforces tenant membership and relies on database uniqueness triggers to prevent collisions with custom domains.
- DELETE /api/workspaces/{tenantId}/websites/{websiteId}/subdomain: owner/admin; removes the mapping and writes an audit event.
- These routes remain unavailable for writes until PLATFORM_SUBDOMAIN_BASE is set and PLATFORM_SUBDOMAIN_READY=true. The readiness flag must not be enabled until wildcard DNS and TLS are configured and tested.

## Public website delivery
- GET requests for an active, certificate-ready custom hostname or active EdSprout-provided subdomain resolve to that website's active immutable release.
- /__edsprout/media/{releaseId}/{assetId} serves only assets included in the current or a previously published release manifest. The R2 bucket remains private.
- Unknown or inactive hostnames do not fall through to another client's website.
- Cloudflare resources and provider secrets are not configured in the current environment. These routes are implemented but cannot provision or serve a real client domain until the platform infrastructure is configured and tested.

## Status codes
400 invalid input; 401 unauthenticated; 403 insufficient role; 404 resource, workspace or inaccessible platform route not found; 409 version conflict or workspace creation conflict; 503 identity integration not configured.

## Membership invitation implementation status
The database includes tenant-scoped invitation records with hashed tokens, seven-day expiry, accepted/revoked state and a database role constraint. Server-side token generation and verified-email eligibility helpers are implemented and tested. The acceptance service checks the verified email against the invitation, revalidates user/workspace state in the write batch, creates membership, consumes the invitation and writes an audit event together. Existing memberships are not silently upgraded by accepting an invitation. A separate revocation service permits only active workspace owners/admins to revoke pending invitations and records the action in the same D1 batch. Invitation creation is also restricted to active workspace owners/admins, rejects duplicate active invitations, and writes the invitation plus audit event in one D1 batch. Its raw token is returned only to trusted server code for immediate email delivery. A Resend HTTP API adapter now builds an HTTPS acceptance link, escapes workspace text for HTML and keeps provider errors from leaking sensitive response details. Delivery requires RESEND_API_KEY, MAIL_FROM and APP_BASE_URL configuration; these are not configured yet. A server-side orchestration service sends the email after issuance and attempts to revoke the invitation if delivery fails. No invitation creation, acceptance or revocation HTTP endpoint is exposed yet; public routes depend on live verified-email authentication, rate limiting and transactional email delivery.


## Client onboarding implementation notes

The account-creation workflow is implemented in `src/client-provisioning.js`. It deliberately separates Better Auth login identity from EdSprout's application principal and tenant membership. The login account begins unverified; the identity layer denies access until Better Auth confirms the email. A retry can recover an auth identity created before an interrupted EdSprout-side transaction. The staff-facing dashboard form is now connected to this route. Rate limiting, first-operator bootstrap, production D1 and email configuration, and end-to-end delivery tests remain outstanding.
