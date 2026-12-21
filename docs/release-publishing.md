# Website releases, public delivery and rollback safety

EdSprout uses one shared website-rendering Worker rather than creating a separate hosting project for every client. A website's editable content is a draft. Preparing a release creates an immutable numbered snapshot and captures the exact media objects referenced by that snapshot. Activating a release switches the website's active version in D1.

This keeps each client's content and media scoped to its tenant while allowing EdSprout to operate one controlled platform.

## Release preparation

- Only an active workspace owner, admin or editor may prepare a release.
- Any active workspace member may view that website's release history.
- The caller must submit the content version currently open. Stale versions are rejected.
- The snapshot is assembled from tenant-scoped D1 content, never from browser-supplied content.
- Content is validated using the normal website content schema and limited to 1 MB.
- Selected logo, hero, gallery and product images are captured in an immutable release media manifest.
- Every referenced image must still be active in that website's media library when the release is prepared.
- Release snapshots and media manifests cannot be edited or deleted through ordinary SQL operations.
- Every prepare and activation action creates an audit event.
- Release numbers are assigned inside the guarded D1 insert using the current per-website maximum, rather than a separate read followed by a write. The unique tenant/website/release-number constraint remains the final collision guard.

## Public delivery model

- Public website HTML is rendered by the shared EdSprout Worker from the active immutable release snapshot.
- Public media URLs contain a release ID and asset ID. The public media handler serves an image only when the manifest belongs to the current or a previously published (superseded) release for a published website. Keeping superseded release images available prevents cached pages and deferred image loads from breaking immediately after a new release is activated.
- The original R2 bucket remains private. There is no public bucket URL.
- If a client removes an image from their editable media library after a release has captured it, EdSprout retains the underlying object so the active site and older rollback releases continue working.
- Public hostname lookup requires either an active, certificate-ready custom-domain record or an active EdSprout-provided subdomain mapping, plus an active tenant, a published website and an active release. Unknown hostnames do not resolve to another client's site.
- HTML is cached briefly. Release media is immutable and can be cached for a long period.

## Activation safeguards

- Only workspace owners and administrators can activate a prepared release.
- Before activation, the Worker checks the release manifest, verifies every referenced object exists in private R2, and runs the same website renderer used for public pages.
- The active release pointer, release statuses and audit record are changed in one D1 batch. A release is not activated if the guarded pointer update fails.
- The previous active release is marked superseded, not deleted. Its immutable snapshot and media manifest remain available for rollback.
- Owners and administrators can restore a superseded release from the dashboard. Restoration repeats the image and render checks, switches the active pointer and records a separate audit event.
- Activation does not by itself create a public address. A verified hostname must also be connected.

## Implemented

- migrations/0009_website_releases.sql: immutable content snapshots and release history.
- migrations/0010_website_release_assets.sql: immutable media manifests.
- src/publishing.js: snapshot preparation, asset capture, release history and guarded activation.
- src/public-site.js: public custom-hostname rendering and active-release media delivery.
- src/preview.js: shared renderer for private previews and public releases.
- src/media-api.js: protects the private media library and retains objects referenced by release history.
- src/worker.js: public routes run before the dashboard fallback; release activation remains behind authenticated workspace membership.
- Dashboard: owners/admins can activate prepared releases; editors can prepare but cannot activate; viewers can only inspect history.
- Automated tests cover release snapshots, media manifests, missing-image safeguards, public host resolution, public media isolation and schema immutability.

## Still required before a real business goes live

- Cloudflare D1 and private R2 resources must be created and configured.
- Cloudflare for SaaS must be connected to a zone controlled by EdSprout.
- DNS ownership verification and custom-hostname provisioning workflows must be completed and tested.
- The EdSprout-provided subdomain registry and dashboard flow are implemented. Wildcard DNS, Worker routing, TLS and deployed end-to-end checks still need to be configured before those addresses can be enabled.
- End-to-end rollback testing must be completed against the deployed D1 and R2 resources.
- End-to-end tests must run against a deployed Worker, D1, R2 and real test hostname.
- Authentication, email delivery, security headers, rate limits, backup and operational monitoring must be verified in the deployed environment.

Do not use real client information or connect Cloudflare until the remaining provisioning and end-to-end checks are ready. A prepared or activated release is not proof that a public hostname is already working.
