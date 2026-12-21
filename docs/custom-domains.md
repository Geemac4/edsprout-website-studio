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

## EdSprout-provided website addresses

Clients who do not own a domain can use an address hosted under an EdSprout-owned base domain. Each website receives one chosen label, for example `client-name.example.com`. The actual base domain is selected by EdSprout and is not hard-coded in the application.

The platform-side registry and editor are implemented:
- Migration `0014_website_subdomains.sql` stores one subdomain per website and enforces a globally unique hostname.
- Database triggers prevent a customer-owned custom domain and an EdSprout-provided subdomain from claiming the same hostname.
- Workspace members can view the assigned address; only owners/admins can create, change or remove it.
- Reserved labels such as `www`, `api`, `admin` and `studio` cannot be assigned.
- Public website resolution uses the same tenant/site/release checks for both hostname types.

Use the owned zone's root domain as the base, such as `edsprout.com`, so each client receives one first-level hostname such as `client-name.edsprout.com`. Do not use a nested base such as `sites.edsprout.com`, which would require separate wildcard certificate coverage. The platform also reserves its own dashboard, SaaS target and infrastructure hostnames from client custom-domain claims.

The address editor stays hidden until both Worker variables are configured:
- `PLATFORM_SUBDOMAIN_BASE`: the EdSprout-owned base domain for client addresses.
- `PLATFORM_SUBDOMAIN_READY=true`: set only after wildcard DNS and TLS routing have been configured and tested.

No base domain has been selected or connected yet. Do not set the readiness flag or expose the address editor before the wildcard host is actually ready. This feature does not require creating a separate hosting project for each client.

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
- Reject unknown hostnames rather than falling back to another tenant's website or the EdSprout dashboard.
- Verification tokens are random, short-lived at the workflow layer, and stored only as hashes. DNS instructions are returned only to an authorized user.
- Provider API credentials remain Cloudflare Worker secrets and are never exposed to the browser.
- Domain deletion and provider cleanup must be retryable and audited.

## DNS and apex-domain caveat

The supported first setup is a `www` subdomain CNAME pointing to the EdSprout SaaS target. The current automated readiness check verifies standard CNAME answers. Root/apex domains (for example, `example.com` without `www`) may use ALIAS/ANAME or CNAME flattening, but those answers do not always expose a CNAME record for EdSprout to verify. Until apex verification is implemented and tested, guide owners to connect `www` and redirect the root domain to it. Cloudflare documents separate requirements for apex proxying.

## Current implementation status

Migration `0008_custom_domains.sql` establishes the tenant-safe domain registry and lifecycle states. `src/domain-validation.js` normalizes public hostnames and builds the TXT ownership record. Tests cover invalid hostnames, IDN normalization and verification record generation.

The hostname dispatch path is now implemented in the shared Worker: an incoming custom hostname is served only when its domain record is active, its certificate is active, its tenant is active, and its website points to an active release. The public renderer and release-scoped media handler are covered by automated tests.

The dashboard now allows workspace owners and admins to reserve a custom hostname, receive a one-time DNS TXT challenge, and check ownership through a DNS-over-HTTPS lookup. Challenges expire after seven days; only their SHA-256 hashes are stored. A pending challenge can be cancelled and the hostname released. A successfully verified hostname moves to `pending_provider`, not `active`.

The Cloudflare provisioning and certificate-status refresh routes are implemented and tested, but deliberately dormant because the live Cloudflare zone, token, D1 and R2 resources are not configured. The dashboard exposes provider setup only when its required settings validate. Provider-hostname cleanup is now implemented as a retryable, fail-closed operation. EdSprout first disables public routing and marks removal pending, then deletes the Cloudflare custom hostname and its issued certificate, and finally releases the reserved hostname in D1. If Cloudflare is unavailable, the hostname remains reserved and offline until cleanup can be retried. Still outstanding: actual account setup and deployment, activation of the EdSprout wildcard base domain, and deployed end-to-end tests. A verified domain cannot serve a website until Cloudflare reports hostname and certificate status as active and the customer CNAME points to the SaaS target. Do not connect Cloudflare until the staging deployment checklist is ready.


## Domain dashboard API

- `GET /api/workspaces/{tenantId}/websites/{websiteId}/domains`: list domains for workspace members without exposing verification secrets.
- `POST /api/workspaces/{tenantId}/websites/{websiteId}/domains`: owner/admin only; reserve a hostname and return its one-time TXT instructions.
- `POST /api/workspaces/{tenantId}/websites/{websiteId}/domains/{domainId}/verify`: owner/admin only; resolve the TXT record and advance a matching, unexpired challenge to `pending_provider`.
- `POST /api/workspaces/{tenantId}/websites/{websiteId}/domains/{domainId}/provision`: owner/admin only; create or safely reuse the Cloudflare custom hostname and persist its public DNS instructions.
- `POST /api/workspaces/{tenantId}/websites/{websiteId}/domains/{domainId}/refresh`: owner/admin only; refresh hostname and certificate state and activate only after the provider states and customer CNAME are ready.
- `DELETE /api/workspaces/{tenantId}/websites/{websiteId}/domains/{domainId}`: owner/admin only; removes an unverified challenge directly, or disables public routing, deletes the provider hostname/certificate and releases the reservation. If provider cleanup fails, the hostname remains reserved and offline so the owner can retry.

A website can have up to five non-removed domain records. The hostname remains globally unique while reserved. The raw verification token is returned only when the challenge is created and is never stored in D1 or returned by the listing API.


## Cloudflare for SaaS provider adapter

The server-side adapter is implemented in `src/cloudflare-saas.js`. It:
- Creates a custom hostname using Cloudflare's Custom Hostnames API and TXT certificate validation.
- Deletes provider hostnames and their issued certificates through Cloudflare's documented DELETE endpoint; retries safely treat a provider 404 as already deleted.
- Attaches an EdSprout domain-record ID as provider metadata so a retry can safely find and reuse the same provider hostname.
- Retrieves the provider's certificate TXT validation records and separate hostname-ownership TXT record.
- Tracks hostname activation and certificate status independently.
- Requires the configured SaaS CNAME target to resolve for the customer hostname before EdSprout marks the domain active.
- Keeps the Cloudflare API token server-side. The dashboard receives only public DNS instructions.

The provider integration requires these Worker settings:
- Secret `CLOUDFLARE_API_TOKEN`: a narrowly scoped API token with SSL and Certificates Read and Write permissions.
- Variable `CLOUDFLARE_ZONE_ID`: the EdSprout SaaS zone ID.
- Variable `CLOUDFLARE_SAAS_TARGET`: the customer-facing CNAME target configured in the SaaS zone.

The provider adapter is deliberately dormant until all three settings validate. No API token, zone ID, DNS zone or customer hostname has been connected in the live environment.

Cloudflare's official setup guide requires a configured fallback origin and recommends a CNAME target for customer hostnames. Production readiness requires both the hostname status and SSL certificate status to be `active`, plus the customer DNS record pointing to the SaaS target. See:
- https://developers.cloudflare.com/cloudflare-for-platforms/cloudflare-for-saas/start/getting-started/
- https://developers.cloudflare.com/api/custom-hostnames/methods/create/
- https://developers.cloudflare.com/api/custom-hostnames/methods/get/
