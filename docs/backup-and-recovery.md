# EdSprout Website Studio: backup and recovery plan

**Status: procedure designed, not yet configured or rehearsed.** There is no live D1 database or R2 bucket today. This document must be completed with actual resource names, retention decisions and a successful recovery drill before the first real-business pilot.

## 1. What must be protected

- **D1 database:** users, memberships, workspace and website records, content, media metadata, domains, audit events and immutable website releases.
- **R2 media objects:** uploaded logos, hero images, gallery images and product/service images. D1 records contain storage keys and release references, so database and object recovery must be coordinated.
- **Application configuration:** source code and ordered migrations are versioned in GitHub. Worker secrets are not stored in Git and must be recoverable through the account owner's approved secret-management process.
- **Domain and email configuration:** DNS, Cloudflare for SaaS settings, sender-domain verification and Worker variables must be documented separately from customer content.

R2's durability protections reduce the risk of infrastructure-level object loss, but durability is not a substitute for an independent recoverable copy. See Cloudflare's [R2 durability documentation](https://developers.cloudflare.com/r2/reference/durability/).

## 2. D1 recovery

D1 production databases support Time Travel point-in-time recovery. Cloudflare currently documents a retention window of 7 days on Workers Free and 30 days on Workers Paid. Time Travel is automatically enabled for supported production-storage databases. Before relying on it, verify the actual database reports the production storage version with `wrangler d1 info`.

Official guide: [D1 Time Travel and backups](https://developers.cloudflare.com/d1/reference/time-travel/).

Operational rules:
1. Record the database name, ID, storage version, account plan and available recovery window in the private operations record.
2. Before a risky migration or data-maintenance operation, record a current Time Travel bookmark and create an additional export where appropriate.
3. Monitor the database and retain an independent export outside the D1 recovery window. A scheduled D1-to-R2 export is a future automation task, not something this repository currently performs.
4. Restrict restore permission to the platform owner and a designated recovery operator. Never expose restore controls in the client dashboard.
5. For suspected corruption, stop writes and publishing first. Identify the incident time and the last known-good point. Preserve the current state/bookmark before restoring.
6. Restore only after an explicit incident decision. A Time Travel restore overwrites the live database and discards later writes. Verify the chosen point carefully.
7. After restoration, run schema checks and verify representative users, workspace memberships, websites, content versions, release records and audit history. Reconcile any legitimate writes made after the recovery point before reopening access.

Example inspection commands (run only against the confirmed target database):

```sh
npx wrangler d1 info edsprout-studio
npx wrangler d1 time-travel info edsprout-studio
```

A restore is destructive. Do not paste database IDs, account identifiers or credentials into public issues or chat. Follow the current Cloudflare guide for the exact restore command and confirmation steps.

## 3. R2 media protection

The primary media bucket must remain private. Before real customer uploads are accepted, establish a separate backup destination with access controls independent from normal application writes.

The backup process must:
- Copy every active media object and every object referenced by a current or retained website release.
- Preserve the exact storage key, object bytes, content type and relevant metadata needed to reconstruct the object.
- Record an inventory containing the key, byte size, content type, checksum, copy time and verification result.
- Verify copied objects by checksum or equivalent byte comparison.
- Retain deleted/replaced source objects long enough to cover the agreed recovery window. Do not let ordinary application cleanup delete the only recoverable copy.
- Keep backup credentials separate from the Worker runtime credentials. The public website Worker must not be able to delete backup copies.
- Test restoring a sample logo, gallery image and release-referenced image into a staging bucket and confirm that the restored site renders.

R2 replication/durability features and backup-copy design must be evaluated against current account capabilities and cost before provisioning. Do not assume object versioning or cross-bucket replication is enabled.

## 4. Recovery order

For a database incident:
1. Declare an incident and pause content writes, media deletion, domain changes and publishing.
2. Preserve the current D1 recovery point and current R2 inventory.
3. Select and restore the D1 recovery point using the approved procedure.
4. Check that every referenced R2 key exists. Restore missing objects from the independent media copy.
5. Validate tenant boundaries, authentication mapping, content versions, release activation and domain assignments.
6. Run the staging acceptance checks relevant to the incident.
7. Reopen writes and publishing only after the recovery operator and platform owner approve.

For an isolated media incident, keep D1 unchanged where possible. Restore only the missing objects at their original keys, verify their checksums and confirm the relevant public release or private preview loads.

For a bad application deployment, roll back to the last known-good Worker deployment and keep database state unchanged unless evidence shows a database migration also caused the incident. Do not automatically roll back schema migrations.

## 5. Recovery targets and drills

Initial operating targets for the first pilot:
- **D1 recovery point:** within the provider's currently available Time Travel retention window; the practical data-loss window depends on when the incident is detected and the selected restore point.
- **R2 recovery point:** no more than 24 hours old once a daily independent copy is implemented and verified.
- **Recovery time:** establish a measured target only after a full rehearsal. Do not advertise an untested recovery-time guarantee.

Before production approval:
- [ ] Confirm D1 storage version and actual Time Travel retention.
- [ ] Create and secure the independent R2 backup destination.
- [ ] Implement and schedule the R2 copy and inventory process.
- [ ] Decide how longer-term D1 exports will be stored and retained.
- [ ] Complete one D1 restore drill in staging using synthetic data.
- [ ] Complete one R2 object restore drill in staging.
- [ ] Confirm secrets and DNS can be reconstructed without storing them in GitHub.
- [ ] Record who can declare an incident, approve a restore and verify recovery.
- [ ] Record drill date, duration, results, data gaps and corrective actions.

**No backup or recovery mechanism is considered operational until it has been configured, tested and recorded.**
