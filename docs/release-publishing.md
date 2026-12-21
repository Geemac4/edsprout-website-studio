# Release snapshots and publication safety

A website's editable content is a draft. Preparing a release copies the validated content into a numbered immutable snapshot. This creates a stable version for preview, deployment, rollback and audit history even while the owner continues editing the draft.

## Safety rules

- Only an active workspace owner, admin or editor may prepare a release.
- The caller must submit the content version they currently have open. A stale version is rejected.
- The snapshot is assembled from the website's tenant-scoped D1 content rows, never from browser-supplied content.
- The snapshot is validated using the same content schema as ordinary edits and is limited to 1 MB.
- Each release has a monotonically increasing website-local release number.
- Snapshot fields cannot be modified after creation and release history cannot be deleted through ordinary SQL operations.
- Every prepared release creates an audit event.
- Preparing a release does not make it public. Deployment and public traffic switching are a separate stage.

## Current implementation

Migration `0009_website_releases.sql` creates immutable release snapshots and history. `src/publishing.js` builds a validated snapshot from saved content and prepares a numbered release with an audit event. Automated tests cover snapshot correctness, invalid content, stale content versions and audit creation.

Not yet implemented: preview rendering from a release, deployment to the public hosting layer, atomic activation of a deployed release, rollback UI and public hostname routing. Do not describe a prepared release as a published website.
