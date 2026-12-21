# EdSprout Website Studio: staging acceptance checklist

## Purpose

Use this checklist to decide whether the platform is ready for a first real-business pilot. It is an execution record for staging, not a claim that staging has already been deployed or tested.

**Current status: not started.** The repository and automated tests are not a substitute for a live Cloudflare staging environment.

Use only synthetic users, a fictional business and domains controlled by EdSprout. Do not enter real customer information.

## 1. Entry conditions

Do not begin live staging tests until each item is confirmed.

- [ ] The account owner has approved connecting the EdSprout-controlled Cloudflare account.
- [ ] An EdSprout-owned base domain has been selected for the dashboard and test subdomains.
- [ ] Staging D1 database exists and all migrations apply successfully in order.
- [ ] A private staging R2 bucket is bound to the Worker.
- [ ] The staging Worker and dashboard deploy without placeholder resource IDs.
- [ ] HTTPS dashboard URL and allowed origin are configured.
- [ ] Better Auth secret is stored as a Worker secret.
- [ ] A verified transactional email sender and Resend API key are configured.
- [ ] Cloudflare for SaaS is enabled for the EdSprout zone, with fallback origin and customer CNAME target configured.
- [ ] EdSprout-provided subdomain wildcard DNS, Worker route and TLS have been configured and verified before enabling the subdomain feature flag.
- [ ] Cloudflare edge rate limits are configured for authentication and expensive API routes.
- [ ] D1 and R2 backup/recovery approach is documented.
- [ ] D1 Time Travel support and retention are confirmed for the actual staging database.
- [ ] An independent private R2 backup copy and inventory process are configured.
- [ ] CI is green on the exact commit intended for staging.

If any entry condition is missing, stop and resolve it before onboarding a tester.

## 2. Synthetic test setup

Create test-only identities and a fictional business. Suggested business: **Northstar Home Services**. Do not use a real business name, phone number, email, address, logo or customer list.

Prepare:
- [ ] One EdSprout platform operator.
- [ ] One synthetic client workspace owner.
- [ ] One workspace admin.
- [ ] One editor.
- [ ] One viewer.
- [ ] One unrelated user with no membership in the test workspace.
- [ ] One EdSprout-controlled test subdomain.
- [ ] One EdSprout-controlled test custom domain, if custom-domain testing is included.

Use unique test email aliases that can receive verification messages. Use generated test passwords and never place credentials in this checklist, GitHub commits or issue comments.

## 3. Authentication and account security

- [ ] A newly provisioned synthetic client receives a verification email.
- [ ] An unverified account cannot use protected workspace APIs.
- [ ] A verified user can sign in and reach the dashboard.
- [ ] Invalid credentials are rejected without revealing whether an account exists.
- [ ] Repeated sign-in attempts are rate-limited.
- [ ] Password recovery sends a valid, same-origin reset link.
- [ ] A valid reset link changes the password and the new password works.
- [ ] An expired or reused reset token is rejected.
- [ ] Sign-out invalidates the session.
- [ ] Session cookies use secure settings on HTTPS.
- [ ] An ordinary client account cannot access platform-operator routes.
- [ ] A platform operator can access platform administration but does not automatically gain access to a client's workspace.

Record any unexpected email delivery, redirect, cookie or authorization behaviour as a defect.

## 4. Workspace onboarding and tenant isolation

- [ ] The platform operator provisions the synthetic client workspace.
- [ ] The first owner membership and draft website are created correctly.
- [ ] The owner sees only their own workspace and websites.
- [ ] The unrelated user cannot list or read the test workspace or website.
- [ ] Changing tenant or website IDs in API requests does not expose another tenant's data.
- [ ] An owner can view and manage workspace content.
- [ ] An admin can perform the permitted management actions.
- [ ] An editor can edit content but cannot perform owner/admin-only actions.
- [ ] A viewer can read content but cannot save changes, upload or delete media, publish or manage domains.
- [ ] A removed or inactive membership loses access on the next protected request.
- [ ] Audit records identify the acting user and correct tenant for supported operations.

Do not proceed if any cross-tenant access is possible.

## 5. Website editing and preview

- [ ] Save and reload business name, descriptor, tagline and description.
- [ ] Save and reload phone, WhatsApp, email, address and opening hours.
- [ ] Save and reload About, Vision, Mission and core values.
- [ ] Add, edit, hide, reorder if supported, and remove pages.
- [ ] Add, edit, hide and remove products or services.
- [ ] Save each theme colour using the visible colour picker.
- [ ] Refresh the dashboard and confirm saved values persist.
- [ ] Confirm stale edits produce a clear conflict message rather than silently overwriting newer content.
- [ ] Preview shows the current draft without making it public.
- [ ] Preview is private and cannot be opened by an unrelated unauthenticated user.
- [ ] Mobile navigation, page links, contact links and social links behave correctly.
- [ ] Empty optional fields do not create broken labels or empty sections.

## 6. Media library

- [ ] Upload valid JPEG, PNG, WebP and AVIF images within the size limit.
- [ ] Reject unsupported formats and files whose content does not match their declared image type.
- [ ] Reject oversized image files and oversized multipart requests.
- [ ] Uploaded media is stored in the private R2 bucket.
- [ ] Media from one tenant cannot be listed, fetched, assigned or deleted by another tenant.
- [ ] Assign an image as the logo and hero image.
- [ ] Add and remove gallery images.
- [ ] Assign an image to a product or service.
- [ ] Confirm images render in private preview.
- [ ] Delete an image and confirm it cannot be selected for a new release.
- [ ] Confirm images used by a published or superseded release remain available where required for cached pages.
- [ ] Confirm viewers cannot upload or delete media.

## 7. Publishing, public delivery and rollback

- [ ] Prepare a release from saved content.
- [ ] Confirm release numbers are sequential and unique for the website.
- [ ] Confirm a prepared release is not publicly accessible.
- [ ] Activate a release using an authorized owner/admin account.
- [ ] Open the public test hostname in a private browser session.
- [ ] Confirm the public site displays the activated release, not unsaved draft changes.
- [ ] Confirm public pages, images, navigation, contact links and social links work on mobile and desktop.
- [ ] Make a second change and publish a second release.
- [ ] Roll back to the earlier release.
- [ ] Confirm the public website returns to the earlier content and its images still load.
- [ ] Confirm a user without the required role cannot activate or roll back a release.
- [ ] Confirm unknown hostnames return a non-site response and never display another customer's website.

## 8. Domain lifecycle

### EdSprout-provided subdomain

- [ ] Allocate a unique synthetic subdomain to the test website.
- [ ] Confirm duplicate subdomain allocation is rejected.
- [ ] Confirm the public hostname resolves to the correct website only.
- [ ] Confirm HTTPS certificate and routing work.
- [ ] Confirm an unallocated or unknown subdomain does not resolve to a client website.
- [ ] Confirm disabling the subdomain readiness flag prevents new allocations or activation as designed.

### Customer custom domain

- [ ] Add an EdSprout-controlled test hostname.
- [ ] Confirm the DNS TXT ownership challenge is displayed once and stored as a hash.
- [ ] Confirm an incorrect TXT record does not verify.
- [ ] Confirm the correct TXT record verifies before its expiry.
- [ ] Confirm an expired challenge cannot be used.
- [ ] Provision the hostname through Cloudflare for SaaS.
- [ ] Confirm provider ownership validation and certificate validation are tracked separately.
- [ ] Confirm a hostname is not activated until provider status, certificate status and customer CNAME readiness all pass.
- [ ] Confirm the active hostname serves only the assigned website.
- [ ] Confirm provider or DNS readiness loss fails closed.
- [ ] Confirm pending challenges can be cancelled and a provider-connected hostname is not treated as safely removed until provider cleanup is complete.
- [ ] Test apex/root-domain instructions separately; do not claim automated apex support unless ALIAS/ANAME or flattened-apex behaviour is verified. The initial supported path is a `www` CNAME.

## 9. Operational and security checks

- [ ] Worker logs do not contain passwords, session tokens, reset tokens, invitation tokens, API keys or full private email links.
- [ ] Error responses do not reveal secrets, provider response bodies or another tenant's records.
- [ ] Browser security headers are present on dashboard, auth and JSON API responses.
- [ ] HTTPS responses include HSTS.
- [ ] Rate-limit rules block abusive bursts without disrupting normal editing and uploads.
- [ ] R2 remains private; there is no unintended public bucket endpoint.
- [ ] D1 Time Travel restore is rehearsed in staging using synthetic data.
- [ ] R2 backup copy is verified and a sample media object is restored in staging.
- [ ] D1 and R2 recovery are tested together for release-referenced media.
- [ ] Backup access is separate from normal Worker write/delete permissions.
- [ ] Recovery steps, measured duration and recovery gaps are recorded.
- [ ] A staging rollback/redeploy procedure is documented and rehearsed.
- [ ] Monitoring and alerting can identify Worker errors, failed email delivery and storage/provider failures.

## 10. Defect handling and sign-off

For each failed test, record:
- Test section and checkbox.
- Expected behaviour.
- Actual behaviour.
- Severity: blocker, high, medium or low.
- Reproduction steps using synthetic data only.
- Fix commit and retest result.

### Release decision

**Do not approve a real-business pilot if any of these remain unresolved:**
- Cross-tenant data exposure or authorization bypass.
- Authentication, session or password-recovery failure.
- Data loss or incorrect workspace ownership.
- Public preview exposure or wrong-tenant public routing.
- Broken publishing, rollback or release media.
- Uncontrolled custom-domain activation.
- Secrets exposed in logs or responses.
- No usable backup/recovery procedure.

Pilot approval requires:
- [ ] All blocker and high-severity defects closed and retested.
- [ ] All sections 3 through 9 passed or explicitly marked not applicable with a reason.
- [ ] CI green on the final staging candidate commit.
- [ ] Account owner reviews the staging result.
- [ ] Account owner explicitly approves using the first real business and its information.

**Current release decision: NOT READY.** This changes only after live staging evidence and explicit approval are recorded.
