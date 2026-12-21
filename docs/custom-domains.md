# Custom domain architecture

## Product promise

A business owner may publish a website on an EdSprout-provided address or connect a domain they already own, such as `www.example.com`. Buying a domain through EdSprout can be offered later as an optional service. A custom domain is never required to use the website editor.

## Selected delivery direction

Use **Cloudflare for SaaS custom hostnames** with the EdSprout Worker as the fallback origin. Cloudflare documents this as a supported pattern for SaaS providers: customer hostnames are validated, certificates are provisioned, and a wildcard Worker route can receive traffic for all custom hostnames. The Worker then resolves the request hostname to the correct published website.

This is preferable to creating a separate Cloudflare Pages project for every customer. It keeps the hosting and routing control in EdSprout's platform and avoids requiring each client to manage a hosting project.

Official Cloudflare references:
- https://developers.cloudflare.com/cloudflare-for-platforms/cloudflare-for-saas/
- https://developers.cloudflare.com/cloudflare-for-platforms/cloudflare-for-saas/start/advanced-settings/worker-as-origin/
- https://developers.cloudflare.com/cloudflare-for-platforms/cloudflare-for-saas/start/getting-started/
- https://developers.cloudflare.com/cloudflare-for-platforms/workers-for-platforms/configuration/hostname-routing/

## Domain connection journey

1. A workspace owner or authorized administrator enters a domain name in the website settings.
2. EdSprout normalizes the hostname and reserves it globally. The same hostname cannot be attached to two websites, even while verification is pending.
3. EdSprout generates a random DNS verification token. Only its hash is stored in D1. The owner is shown a TXT record to add at their DNS provider.
4. EdSprout checks the TXT record. Successful DNS ownership verification changes the record to `pending_provider`.
5. EdSprout creates the Cloudflare for SaaS custom hostname and tracks the provider hostname ID and certificate status.
6. The hostname is not treated as live until Cloudflare reports both hostname activation and an active TLS certificate.
7. Once active, requests are routed by the normalized request hostname to exactly one active website mapping.
8. Removing a domain disables the mapping and starts provider cleanup. The hostname must not be reassigned until cleanup is confirmed.

## Data and security rules

- Every domain belongs to one tenant and one website through a composite foreign key.
- Hostnames are globally unique and stored in normalized lowercase form.
- A domain cannot become active until ownership verification and certificate activation are complete.
- The database permits at most one active primary domain per website.
- Domain-management actions require an owner/admin permission check. Editors and viewers cannot connect or remove domains.
- Never trust a browser-supplied tenant or website ID without checking membership.
- Never route a request to a website using an unverified or inactive hostname.
- Reject unknown hostnames rather than falling back to another tenant's website.
- Verification tokens are random, short-lived at the workflow layer, and stored only as hashes. DNS instructions are returned only to an authorized user.
- Provider API credentials remain Cloudflare Worker secrets and are never exposed to the browser.
- Domain deletion and provider cleanup must be retryable and audited.

## DNS and apex-domain caveat

The easiest setup for most owners is a `www` subdomain CNAME pointing to the EdSprout SaaS target. The root/apex domain (for example, `example.com` without `www`) depends on the DNS provider's ALIAS/ANAME or CNAME-flattening support. Cloudflare documents a separate Enterprise add-on for its own apex proxying feature, so EdSprout must not promise that every DNS provider can point an apex domain in exactly the same way. We can guide each owner to redirect the root domain to `www` where appropriate.

## Current implementation status

Migration `0008_custom_domains.sql` establishes the tenant-safe domain registry and lifecycle states. `src/domain-validation.js` normalizes public hostnames and builds the TXT ownership record. Tests cover invalid hostnames, IDN normalization and verification record generation.

The hostname dispatch path is now implemented in the shared Worker: an incoming custom hostname is served only when its domain record is active, its certificate is active, its tenant is active, and its website points to an active release. The public renderer and release-scoped media handler are covered by automated tests.

The dashboard now allows workspace owners and admins to reserve a custom hostname, receive a one-time DNS TXT challenge, and check ownership through a DNS-over-HTTPS lookup. Challenges expire after seven days; only their SHA-256 hashes are stored. A pending challenge can be cancelled and the hostname released. A successfully verified hostname moves to `pending_provider`, not `active`.

Still not enabled: Cloudflare API provisioning, certificate polling, provider cleanup, and an EdSprout-provided subdomain flow. A verified domain cannot serve a website until Cloudflare for SaaS and D1/R2 resources are configured and provider activation/certificate status are confirmed. Do not connect Cloudflare yet.


## Domain dashboard API

- `GET /api/workspaces/{tenantId}/websites/{websiteId}/domains`: list domains for workspace members without exposing verification secrets.
- `POST /api/workspaces/{tenantId}/websites/{websiteId}/domains`: owner/admin only; reserve a hostname and return its one-time TXT instructions.
- `POST /api/workspaces/{tenantId}/websites/{websiteId}/domains/{domainId}/verify`: owner/admin only; resolve the TXT record and advance a matching, unexpired challenge to `pending_provider`.
- `DELETE /api/workspaces/{tenantId}/websites/{websiteId}/domains/{domainId}`: owner/admin only; cancel and delete only a pending DNS challenge. Provider-connected domains require provider cleanup before removal.

A website can have up to five non-removed domain records. The hostname remains globally unique while reserved. The raw verification token is returned only when the challenge is created and is never stored in D1 or returned by the listing API.
