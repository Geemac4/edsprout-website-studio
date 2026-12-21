# Release snapshots and publication safety

A website's editable content is a draft. Preparing a release copies the validated content into a numbered immutable snapshot. This creates a stable version for review, deployment, rollback and audit history even while the owner continues editing the draft.

## Safety rules

- Only an active workspace owner, admin or editor may prepare a release.
- Any active workspace member may view that website's release history.
- The caller must submit the content version they currently have open. A stale version is rejected.
- The snapshot is assembled from the website's tenant-scoped D1 content rows, never from browser-supplied content.
- The snapshot is validated using the same content schema as ordinary edits and is limited to 1 MB.
- Each release has a website-local release number.
- Snapshot fields cannot be modified after creation and release history cannot be deleted through ordinary SQL operations.
- Every prepared release creates an audit event.
- The dashboard clearly labels prepared releases as private and not public.
- Preparing a release does not make it public. Deployment and public traffic switching are a separate stage.

## Implemented

- Migration `0009_website_releases.sql` creates immutable release snapshots and release history.
- `src/publishing.js` validates saved content, prepares numbered snapshots and lists release history.
- `GET /api/workspaces/{tenantId}/websites/{websiteId}/releases` returns only that member's website release history.
- `POST /api/workspaces/{tenantId}/websites/{websiteId}/releases` prepares a snapshot for owners, admins and editors. It checks the submitted content version and returns `public: false`.
- The website editor displays release history and a **Prepare release** action. Viewers can inspect history but cannot prepare a release.
- Automated tests cover snapshot correctness, invalid content, stale versions, audit creation, workspace access and role restrictions.

## Not yet implemented

- A production deployment adapter that safely stores a release's public assets and confirms the deployment is available.
- Public media delivery. Current media URLs require an authenticated workspace session, so they must not be copied unchanged into a public website.
- A public hostname resolver that maps a verified domain or EdSprout subdomain to exactly one active website release.
- Atomic activation only after deployment verification.
- Rollback to a previously deployed release, including its associated public media.
- A public website renderer and end-to-end checks for mobile layouts, links, forms, metadata and security headers.

Do not describe a prepared release as a published website. Do not connect Cloudflare or use real client information until the deployment, media and hostname architecture is implemented and tested.
