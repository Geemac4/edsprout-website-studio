# Cloudflare deployment runbook

This is a preparation document only. It is not an instruction to connect Cloudflare today. Do not create resources or add secrets until the platform has passed the pre-deployment checks and the account owner has approved the connection.

## 1. Confirm the EdSprout platform domain

Before provisioning, confirm a domain controlled by EdSprout that can host:
- The management application, for example `studio.yourdomain.com`.
- The customer CNAME target, for example `customers.yourdomain.com`.
- Customer subdomains such as `client-name.yourdomain.com`, using a wildcard DNS record and Worker route on the owned root domain.

The domain must be in an EdSprout-controlled Cloudflare zone. Do not use the Butter & Gold demo site or a client's domain as the platform origin.

## 2. Create Cloudflare resources

Create:
- A D1 database named `edsprout-studio`.
- A private R2 bucket for customer website media.
- A Cloudflare Worker deployment for `edsprout-website-studio-api`.

Apply every migration in order with Wrangler's remote D1 migration command. Keep the R2 bucket private. Do not enable public bucket access.

The repository's `wrangler.toml` intentionally contains placeholder IDs. Replace them only after the real resources have been created. Never commit production IDs if organizational policy treats them as sensitive, and never commit secrets.

## 3. Configure the SaaS zone

In the EdSprout zone:
1. Enable Cloudflare for SaaS.
2. Configure the fallback origin to the EdSprout public website Worker.
3. Create a customer-facing CNAME target such as `customers.yourdomain.com` pointing to the fallback origin.
4. Confirm the fallback origin and target are active before onboarding any customer hostname.
5. Confirm the Worker receives the original customer hostname in the request Host header.
6. For EdSprout-provided addresses, configure wildcard DNS and a Worker route for `*.yourdomain.com/*` to the shared Worker, and verify that edge TLS covers first-level customer hostnames. Use the root zone as the subdomain base, not a nested hostname.

Cloudflare's setup guide describes the fallback origin and optional CNAME target:
https://developers.cloudflare.com/cloudflare-for-platforms/cloudflare-for-saas/start/getting-started/

Worker-as-origin guidance:
https://developers.cloudflare.com/cloudflare-for-platforms/cloudflare-for-saas/start/advanced-settings/worker-as-origin/

## 4. Configure Worker variables and secrets

Worker variables:
- `APP_BASE_URL`: the final HTTPS management application URL.
- `MAIL_FROM`: sender identity on a verified email domain.
- `CLOUDFLARE_ZONE_ID`: the EdSprout SaaS zone ID.
- `CLOUDFLARE_SAAS_TARGET`: the exact customer-facing CNAME target.
- `PLATFORM_SUBDOMAIN_BASE`: the EdSprout-owned root domain used for client addresses, for example `yourdomain.com`.
- `PLATFORM_SUBDOMAIN_READY=true`: set only after wildcard DNS, Worker routing and TLS have been verified in staging. Leave unset until then.

Worker secrets:
- `BETTER_AUTH_SECRET`: a cryptographically random secret of at least 32 characters.
- `RESEND_API_KEY`: the transactional email API key.
- `CLOUDFLARE_API_TOKEN`: a scoped Cloudflare API token.

The Cloudflare token needs SSL and Certificates Read and Write permissions for custom-hostname creation, listing and status checks. Do not use the Global API Key. Cloudflare's API reference documents the required permissions:
https://developers.cloudflare.com/api/custom-hostnames/methods/create/
https://developers.cloudflare.com/api/custom-hostnames/methods/get/

## 5. Configure email

Verify the sender domain with the email provider before enabling real sign-in, password recovery or invitations. Set the sender address in `MAIL_FROM` and keep the provider API key in Worker secret storage. Test delivery and links end to end.

## 6. Deploy a staging environment

Before production:
- Apply D1 migrations to the remote staging database.
- Bind the private R2 bucket as `MEDIA`.
- Configure all required variables and secrets.
- Deploy the Worker and dashboard assets.
- Confirm the health endpoint, sign-in, verification, password recovery and first-operator bootstrap.
- Confirm client provisioning and workspace isolation.
- Test media upload, private preview, release activation and rollback.
- Test custom domain ownership verification, Cloudflare provider validation records, CNAME routing and certificate readiness using a synthetic domain controlled by EdSprout.
- Test a synthetic EdSprout-provided hostname under the wildcard base domain, including DNS, TLS, public release routing and unknown-subdomain rejection.
- Confirm unknown hostnames do not resolve to a client website.
- Confirm a superseded release's media remains available to cached pages.

Do not use real client information during staging.

## 7. Backup and recovery

Follow [the backup and recovery plan](backup-and-recovery.md). Verify D1 Time Travel support and retention on the actual database, configure an independent private R2 media copy, and complete both database and media restore drills in staging. Provider durability alone is not an independent backup. Do not mark this gate complete based on documentation alone.

## 8. Production approval gate

Production setup requires all of the following:
- A confirmed EdSprout-owned platform domain.
- Successful staging end-to-end tests.
- Verified transactional email.
- Configured and rehearsed D1 and R2 backup/recovery, with a recorded successful restore drill.
- Rate limits, monitoring and security review.
- First platform operator bootstrapped through `docs/platform-operator-bootstrap.md`.
- Explicit approval before the first real business is onboarded.

The Cloudflare provider adapter remains dormant until its three configuration values validate. A verified customer TXT record alone does not make a website public.


## 6.1 Configure edge rate limits

The Better Auth application limiter uses persistent D1 counters for sign-in, password recovery and verification-email endpoints. Before staging is opened to testers, also configure Cloudflare edge rate-limiting rules for the platform Worker. Apply conservative limits to authentication and other expensive `/api/*` requests, with particular attention to media uploads, domain verification/provisioning and publishing actions. Tune thresholds using staging traffic and ensure the rules do not block normal client editing. Test that excess requests receive a rate-limit response and that ordinary use remains functional. Do not treat application-level authentication limits as protection for every Worker route.
