# API contract (initial)

All protected routes require a valid session accepted by the configured identity integration. Responses are JSON and use no-store caching.

## Health

- GET /health: public liveness response.

## Identity

- GET /api/me: current verified user.

## Website content

- GET /api/workspaces/{tenantId}/websites/{websiteId}/content
  - Requires active tenant membership.
  - Returns website metadata and tenant-scoped content records.

- PUT /api/workspaces/{tenantId}/websites/{websiteId}/content
  - Requires owner, admin or editor role.
  - Body: { "expectedVersion": 1, "content": [{ "key": "site", "value": "{\"title\":\"Example\"}" }] }
  - Each value is JSON encoded as a string.
  - Returns 409 VERSION_CONFLICT when the supplied version is stale.

## Status codes

400 invalid input; 401 unauthenticated; 403 insufficient role; 404 resource or workspace not found; 409 version conflict; 503 identity integration not configured.
