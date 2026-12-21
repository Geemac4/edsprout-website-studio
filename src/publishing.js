import { validateContentItems } from "./content-schema.js";
import { renderWebsitePreview } from "./preview.js";

const MAX_SNAPSHOT_BYTES = 1_000_000;

function parseContentRows(rows) {
  if (!Array.isArray(rows) || rows.length < 1 || rows.length > 100) {
    throw Object.assign(new Error("This website has no publishable content."), { status: 400, code: "EMPTY_WEBSITE" });
  }
  const content = rows.map(row => ({ key: row.content_key, value: row.content_json }));
  const problem = validateContentItems(content);
  if (problem) throw Object.assign(new Error(problem), { status: 400, code: "INVALID_CONTENT" });
  return content;
}

export function buildReleaseSnapshot(rows) {
  const content = parseContentRows(rows);
  const snapshot = JSON.stringify(Object.fromEntries(content.map(item => [item.key, JSON.parse(item.value)])));
  if (new TextEncoder().encode(snapshot).length > MAX_SNAPSHOT_BYTES) {
    throw Object.assign(new Error("The website content is too large to prepare for publication."), { status: 413, code: "SNAPSHOT_TOO_LARGE" });
  }
  return snapshot;
}

export function collectReleaseAssetIds(snapshot) {
  const content = typeof snapshot === "string" ? JSON.parse(snapshot) : snapshot;
  const site = content?.site ?? {};
  const products = Array.isArray(content?.products) ? content.products : [];
  const values = [site.logoAssetId, site.heroAssetId, ...(Array.isArray(site.galleryAssetIds) ? site.galleryAssetIds : []),
    ...products.map(product => product?.imageAssetId)];
  const ids = [...new Set(values.filter(value => value !== undefined && value !== null && value !== ""))];
  if (ids.some(id => typeof id !== "string" || !/^[a-zA-Z0-9_-]{1,128}$/.test(id))) {
    throw Object.assign(new Error("One or more selected images are invalid. Re-select the images and try again."), { status: 400, code: "INVALID_RELEASE_ASSET" });
  }
  return ids;
}

// Creates a versioned, immutable snapshot and captures the exact image objects
// it references. Published releases never depend on mutable media-library rows.
export async function prepareWebsiteRelease(db, input) {
  const { tenantId, websiteId, userId, expectedVersion } = input ?? {};
  if (![tenantId, websiteId, userId].every(value => typeof value === "string" && value.length > 0) ||
      !Number.isInteger(expectedVersion) || expectedVersion < 1) {
    throw Object.assign(new Error("A website and current content version are required."), { status: 400, code: "INVALID_INPUT" });
  }

  const website = await db.prepare(
    "SELECT id, status, content_version, current_release_id FROM websites WHERE tenant_id = ? AND id = ?"
  ).bind(tenantId, websiteId).first();
  if (!website) throw Object.assign(new Error("Website not found."), { status: 404, code: "WEBSITE_NOT_FOUND" });
  if (website.content_version !== expectedVersion) {
    throw Object.assign(new Error("This website changed since it was opened. Reload before preparing a release."), { status: 409, code: "VERSION_CONFLICT" });
  }

  const rows = await db.prepare(
    "SELECT content_key, content_json FROM site_content WHERE tenant_id = ? AND website_id = ? ORDER BY content_key"
  ).bind(tenantId, websiteId).all();
  const snapshot = buildReleaseSnapshot(rows.results ?? []);
  const assetIds = collectReleaseAssetIds(snapshot);
  if (assetIds.length) {
    const placeholders = assetIds.map(() => "?").join(",");
    const assets = await db.prepare(
      `SELECT id FROM media_assets WHERE tenant_id = ? AND website_id = ? AND deleted_at IS NULL AND id IN (${placeholders})`
    ).bind(tenantId, websiteId, ...assetIds).all();
    if ((assets.results ?? []).length !== assetIds.length) {
      throw Object.assign(new Error("An image selected for this website is no longer available. Remove it or choose another image before preparing a release."), { status: 409, code: "RELEASE_ASSET_UNAVAILABLE" });
    }
  }

  const releaseId = crypto.randomUUID();
  const releaseId = crypto.randomUUID();
  const now = new Date().toISOString();
  const assetStatements = assetIds.map(assetId => db.prepare(
    "INSERT INTO website_release_assets (id, tenant_id, website_id, release_id, asset_id, storage_key, mime_type, byte_size, created_at) SELECT ?, ?, ?, ?, m.id, m.storage_key, m.mime_type, m.byte_size, ? FROM media_assets m WHERE m.id = ? AND m.tenant_id = ? AND m.website_id = ? AND m.deleted_at IS NULL AND EXISTS (SELECT 1 FROM website_releases r WHERE r.id = ? AND r.tenant_id = ? AND r.website_id = ?)"
  ).bind(crypto.randomUUID(), tenantId, websiteId, releaseId, now, assetId, tenantId, websiteId, releaseId, tenantId, websiteId));
  const assetCountGuard = assetIds.length
    ? `AND (SELECT COUNT(*) FROM media_assets WHERE tenant_id = ? AND website_id = ? AND deleted_at IS NULL AND id IN (${assetIds.map(() => "?").join(",")})) = ?`
    : "";
  const releaseBind = [releaseId, tenantId, websiteId, expectedVersion, snapshot, userId, now, tenantId, websiteId, expectedVersion,
    ...(assetIds.length ? [tenantId, websiteId, ...assetIds, assetIds.length] : [])];
  const results = await db.batch([
    db.prepare(
      `INSERT INTO website_releases (id, tenant_id, website_id, release_number, content_version, snapshot_json, status, created_by, created_at) SELECT ?, ?, ?, COALESCE((SELECT MAX(release_number) FROM website_releases WHERE tenant_id = ? AND website_id = ?), 0) + 1, ?, ?, 'prepared', ?, ? WHERE EXISTS (SELECT 1 FROM websites WHERE tenant_id = ? AND id = ? AND content_version = ?) ${assetCountGuard}`
    ).bind(releaseId, tenantId, websiteId, tenantId, websiteId, expectedVersion, snapshot, userId, now, tenantId, websiteId, expectedVersion,
      ...(assetIds.length ? [tenantId, websiteId, ...assetIds, assetIds.length] : [])),
    ...assetStatements,
    db.prepare(
      "INSERT INTO audit_events (id, tenant_id, actor_user_id, action, resource_type, resource_id, metadata_json) SELECT ?, ?, ?, 'release.prepared', 'website_release', ?, ? WHERE EXISTS (SELECT 1 FROM website_releases WHERE id = ? AND tenant_id = ? AND website_id = ?)"
    ).bind(crypto.randomUUID(), tenantId, userId, releaseId, JSON.stringify({ contentVersion: expectedVersion, assetCount: assetIds.length }), releaseId, tenantId, websiteId)
  ]);

  if (results.some(result => !result.success) || results[0]?.meta?.changes !== 1 ||
      assetStatements.some((_, index) => results[index + 1]?.meta?.changes !== 1)) {
    throw Object.assign(new Error("The release could not be prepared. Reload the website and check its selected images."), { status: 409, code: "RELEASE_PREPARE_FAILED" });
  }

  const created = await db.prepare(
    "SELECT release_number FROM website_releases WHERE id = ? AND tenant_id = ? AND website_id = ?"
  ).bind(releaseId, tenantId, websiteId).first();
  if (!created) {
    throw Object.assign(new Error("The release was saved but its assigned number could not be confirmed. Refresh the release history."), { status: 503, code: "RELEASE_NUMBER_UNAVAILABLE" });
  }
  return { releaseId, releaseNumber: created.release_number, contentVersion: expectedVersion, status: "prepared", assetCount: assetIds.length };
}

export async function listWebsiteReleases(db, tenantId, websiteId) {
  const rows = await db.prepare(
    "SELECT id, release_number, content_version, status, created_at, activated_at FROM website_releases WHERE tenant_id = ? AND website_id = ? ORDER BY release_number DESC LIMIT 50"
  ).bind(tenantId, websiteId).all();
  return (rows.results ?? []).map(row => ({
    id: row.id,
    releaseNumber: row.release_number,
    contentVersion: row.content_version,
    status: row.status,
    createdAt: row.created_at,
    activatedAt: row.activated_at
  }));
}


// Activates only a prepared release whose HTML can be rendered and whose
// immutable media manifest still points to objects present in private R2.
export async function activateWebsiteRelease(db, media, input) {
  const { tenantId, websiteId, releaseId, userId } = input ?? {};
  if (![tenantId, websiteId, releaseId, userId].every(value => typeof value === "string" && value.length > 0)) {
    throw Object.assign(new Error("A website and prepared release are required."), { status: 400, code: "INVALID_INPUT" });
  }

  const row = await db.prepare(
    "SELECT r.id, r.release_number, r.content_version, r.snapshot_json, r.status, w.current_release_id, w.name FROM website_releases r JOIN websites w ON w.tenant_id = r.tenant_id AND w.id = r.website_id WHERE r.tenant_id = ? AND r.website_id = ? AND r.id = ?"
  ).bind(tenantId, websiteId, releaseId).first();
  if (!row) throw Object.assign(new Error("Release not found."), { status: 404, code: "RELEASE_NOT_FOUND" });
  if (row.status === "active" && row.current_release_id === releaseId) {
    return { releaseId, releaseNumber: row.release_number, status: "active", alreadyActive: true };
  }
  if (!["prepared", "superseded"].includes(row.status)) {
    throw Object.assign(new Error("Only a prepared or previous release can be activated."), { status: 409, code: "RELEASE_NOT_ACTIVATABLE" });
  }
  const restoring = row.status === "superseded";

  let snapshot;
  try { snapshot = JSON.parse(row.snapshot_json); }
  catch { throw Object.assign(new Error("The saved release cannot be read."), { status: 409, code: "INVALID_RELEASE_SNAPSHOT" }); }
  const assetIds = collectReleaseAssetIds(snapshot);
  const manifestRows = await db.prepare(
    "SELECT asset_id, storage_key FROM website_release_assets WHERE tenant_id = ? AND website_id = ? AND release_id = ? ORDER BY asset_id"
  ).bind(tenantId, websiteId, releaseId).all();
  const manifest = manifestRows.results ?? [];
  if (manifest.length !== assetIds.length || assetIds.some(id => !manifest.some(asset => asset.asset_id === id))) {
    throw Object.assign(new Error("The release image manifest is incomplete. Prepare a new release before publishing."), { status: 409, code: "RELEASE_ASSET_MANIFEST_INVALID" });
  }
  if (manifest.length) {
    if (!media || typeof media.head !== "function") {
      throw Object.assign(new Error("Image storage is not connected, so this release cannot be published yet."), { status: 503, code: "MEDIA_NOT_CONFIGURED" });
    }
    for (const asset of manifest) {
      const object = await media.head(asset.storage_key);
      if (!object) throw Object.assign(new Error("An image in this release is no longer available. Prepare a new release with the missing image replaced."), { status: 409, code: "RELEASE_ASSET_MISSING" });
    }
  }

  const contentRows = Object.entries(snapshot).map(([content_key, value]) => ({ content_key, content_json: JSON.stringify(value) }));
  try {
    renderWebsitePreview({ id: websiteId, name: row.name }, contentRows, { publicReleaseId: releaseId });
  } catch {
    throw Object.assign(new Error("This release failed its website-render check and was not published."), { status: 409, code: "RELEASE_RENDER_FAILED" });
  }

  const now = new Date().toISOString();
  const results = await db.batch([
    db.prepare(
      "UPDATE websites SET current_release_id = ?, status = 'published', updated_at = ? WHERE tenant_id = ? AND id = ? AND EXISTS (SELECT 1 FROM website_releases WHERE id = ? AND tenant_id = ? AND website_id = ? AND status IN ('prepared','superseded'))"
    ).bind(releaseId, now, tenantId, websiteId, releaseId, tenantId, websiteId),
    db.prepare(
      "UPDATE website_releases SET status = 'superseded' WHERE tenant_id = ? AND website_id = ? AND status = 'active' AND id <> ? AND EXISTS (SELECT 1 FROM websites WHERE tenant_id = ? AND id = ? AND current_release_id = ?)"
    ).bind(tenantId, websiteId, releaseId, tenantId, websiteId, releaseId),
    db.prepare(
      "UPDATE website_releases SET status = 'active', activated_at = ? WHERE id = ? AND tenant_id = ? AND website_id = ? AND status IN ('prepared','superseded') AND EXISTS (SELECT 1 FROM websites WHERE tenant_id = ? AND id = ? AND current_release_id = ?)"
    ).bind(now, releaseId, tenantId, websiteId, tenantId, websiteId, releaseId),
    db.prepare(
      "INSERT INTO audit_events (id, tenant_id, actor_user_id, action, resource_type, resource_id, metadata_json) SELECT ?, ?, ?, ?, 'website_release', ?, ? WHERE EXISTS (SELECT 1 FROM website_releases WHERE id = ? AND tenant_id = ? AND website_id = ? AND status = 'active')"
    ) .bind(crypto.randomUUID(), tenantId, userId, restoring ? 'release.restored' : 'release.activated', releaseId, JSON.stringify({ releaseNumber: row.release_number, contentVersion: row.content_version, previousReleaseId: row.current_release_id }), releaseId, tenantId, websiteId)
  ]);
  if (results.some(result => !result.success) || results[0]?.meta?.changes !== 1 || results[2]?.meta?.changes !== 1 || results[3]?.meta?.changes !== 1) {
    throw Object.assign(new Error("The release could not be activated. Refresh the release history and try again."), { status: 409, code: "RELEASE_ACTIVATION_FAILED" });
  }
  return { releaseId, releaseNumber: row.release_number, status: "active", activatedAt: now, restored: restoring };
}
