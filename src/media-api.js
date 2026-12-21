import { json, errorResponse } from "./http.js";
import { canEdit, getMembership } from "./access.js";
import { validateMediaMetadata, matchesImageSignature, MAX_MEDIA_BYTES } from "./media-validation.js";

const MAX_UPLOAD_REQUEST_BYTES = MAX_MEDIA_BYTES + 128 * 1024;

async function readBoundedUploadBody(request) {
  if (!request.body || typeof request.body.getReader !== "function") {
    throw Object.assign(new Error("Upload body is missing."), { status: 400 });
  }
  const reader = request.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_UPLOAD_REQUEST_BYTES) {
        await reader.cancel();
        throw Object.assign(new Error("Images must be no larger than 5 MB."), { status: 413 });
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const body = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return body;
}

function safeError(status, code, message) {
  return errorResponse(status, code, message);
}

async function authorizedSite(db, tenantId, websiteId, userId) {
  const membership = await getMembership(db, tenantId, userId);
  if (!membership) return { response: safeError(404, "WORKSPACE_NOT_FOUND", "Workspace not found.") };
  const website = await db.prepare(
    "SELECT id FROM websites WHERE tenant_id = ? AND id = ?"
  ).bind(tenantId, websiteId).first();
  if (!website) return { response: safeError(404, "WEBSITE_NOT_FOUND", "Website not found.") };
  return { membership };
}

function mediaRecord(row) {
  return {
    id: row.id,
    websiteId: row.website_id,
    name: row.original_name,
    type: row.mime_type,
    size: row.byte_size,
    createdAt: row.created_at
  };
}

export async function listMedia(request, env, identity, tenantId, websiteId) {
  const access = await authorizedSite(env.DB, tenantId, websiteId, identity.userId);
  if (access.response) return access.response;
  const rows = await env.DB.prepare(
    "SELECT id, website_id, original_name, mime_type, byte_size, created_at FROM media_assets WHERE tenant_id = ? AND website_id = ? AND deleted_at IS NULL ORDER BY created_at DESC LIMIT 200"
  ).bind(tenantId, websiteId).all();
  return json({ media: (rows.results ?? []).map(mediaRecord) });
}

export async function uploadMedia(request, env, identity, tenantId, websiteId) {
  const access = await authorizedSite(env.DB, tenantId, websiteId, identity.userId);
  if (access.response) return access.response;
  if (!canEdit(access.membership.role)) {
    return safeError(403, "FORBIDDEN", "You do not have permission to upload images.");
  }
  if (!env.MEDIA || typeof env.MEDIA.put !== "function") {
    return safeError(503, "MEDIA_NOT_CONFIGURED", "Image storage is not connected yet.");
  }
  const declaredLength = Number(request.headers.get("content-length"));
  if (Number.isFinite(declaredLength) && declaredLength > MAX_UPLOAD_REQUEST_BYTES) {
    return safeError(413, "MEDIA_TOO_LARGE", "Images must be no larger than 5 MB.");
  }

  let form;
  try {
    const boundedBody = await readBoundedUploadBody(request);
    const headers = new Headers(request.headers);
    headers.delete("content-length");
    headers.delete("transfer-encoding");
    const boundedRequest = new Request(request.url, { method: "POST", headers, body: boundedBody });
    form = await boundedRequest.formData();
  } catch (error) {
    if (error?.status === 413) return safeError(413, "MEDIA_TOO_LARGE", "Images must be no larger than 5 MB.");
    return safeError(400, "INVALID_UPLOAD", "Send one image using the image field.");
  }
  const file = form.get("image");
  if (!file || typeof file.arrayBuffer !== "function") {
    return safeError(400, "INVALID_UPLOAD", "Choose an image to upload.");
  }
  const metadata = validateMediaMetadata({ name: file.name, type: file.type, size: file.size });
  if (!metadata.ok) {
    return safeError(metadata.code === "INVALID_MEDIA_SIZE" ? 413 : 415, metadata.code, metadata.message);
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes.byteLength !== metadata.byteSize || !matchesImageSignature(metadata.mimeType, bytes)) {
    return safeError(415, "INVALID_IMAGE_CONTENT", "The file content does not match a supported image format.");
  }

  const id = crypto.randomUUID();
  const storageKey = "tenant/" + tenantId + "/website/" + websiteId + "/" + id;
  const now = new Date().toISOString();
  try {
    await env.MEDIA.put(storageKey, bytes, {
      httpMetadata: { contentType: metadata.mimeType, cacheControl: "private, no-store" },
      customMetadata: { assetId: id, tenantId, websiteId }
    });
  } catch {
    return safeError(503, "MEDIA_STORAGE_FAILED", "The image could not be stored. Please try again.");
  }

  try {
    const results = await env.DB.batch([
      env.DB.prepare("INSERT INTO media_assets (id, tenant_id, website_id, storage_key, original_name, mime_type, byte_size, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
        .bind(id, tenantId, websiteId, storageKey, metadata.originalName, metadata.mimeType, metadata.byteSize, identity.userId, now),
      env.DB.prepare("INSERT INTO audit_events (id, tenant_id, actor_user_id, action, resource_type, resource_id, metadata_json) VALUES (?, ?, ?, 'media.uploaded', 'media_asset', ?, ?)")
        .bind(crypto.randomUUID(), tenantId, identity.userId, id, JSON.stringify({ websiteId, mimeType: metadata.mimeType, byteSize: metadata.byteSize }))
    ]);
    if (results.some(result => !result.success || result.meta?.changes !== 1)) {
      throw new Error("Media metadata transaction did not complete.");
    }
  } catch {
    try { await env.MEDIA.delete(storageKey); }
    catch { console.error("Media object cleanup failed after metadata write failure", { assetId: id, tenantId, websiteId }); }
    return safeError(503, "MEDIA_METADATA_FAILED", "The image could not be registered. Please try again.");
  }

  return json({ uploaded: true, media: { id, websiteId, name: metadata.originalName, type: metadata.mimeType, size: metadata.byteSize, createdAt: now } }, 201);
}

export async function getMedia(request, env, identity, tenantId, websiteId, assetId) {
  const access = await authorizedSite(env.DB, tenantId, websiteId, identity.userId);
  if (access.response) return access.response;
  const row = await env.DB.prepare(
    "SELECT id, storage_key, mime_type, original_name FROM media_assets WHERE id = ? AND tenant_id = ? AND website_id = ? AND deleted_at IS NULL"
  ).bind(assetId, tenantId, websiteId).first();
  if (!row) return safeError(404, "MEDIA_NOT_FOUND", "Image not found.");
  if (!env.MEDIA || typeof env.MEDIA.get !== "function") {
    return safeError(503, "MEDIA_NOT_CONFIGURED", "Image storage is not connected yet.");
  }
  const object = await env.MEDIA.get(row.storage_key);
  if (!object) return safeError(404, "MEDIA_NOT_FOUND", "Image not found.");
  const headers = new Headers({
    "content-type": row.mime_type,
    "content-disposition": "inline; filename=\"image\"",
    "cache-control": "private, no-store",
    "x-content-type-options": "nosniff",
    "content-security-policy": "default-src 'none'; sandbox"
  });
  return new Response(object.body, { status: 200, headers });
}

export async function deleteMedia(request, env, identity, tenantId, websiteId, assetId) {
  const access = await authorizedSite(env.DB, tenantId, websiteId, identity.userId);
  if (access.response) return access.response;
  if (!canEdit(access.membership.role)) {
    return safeError(403, "FORBIDDEN", "You do not have permission to delete images.");
  }
  if (!env.MEDIA || typeof env.MEDIA.delete !== "function") {
    return safeError(503, "MEDIA_NOT_CONFIGURED", "Image storage is not connected yet.");
  }
  const row = await env.DB.prepare(
    "SELECT id, storage_key, deleted_at FROM media_assets WHERE id = ? AND tenant_id = ? AND website_id = ?"
  ).bind(assetId, tenantId, websiteId).first();
  if (!row) return safeError(404, "MEDIA_NOT_FOUND", "Image not found.");

  if (!row.deleted_at) {
    const now = new Date().toISOString();
    const results = await env.DB.batch([
      env.DB.prepare("UPDATE media_assets SET deleted_at = ? WHERE id = ? AND tenant_id = ? AND website_id = ? AND deleted_at IS NULL")
        .bind(now, assetId, tenantId, websiteId),
      env.DB.prepare("INSERT INTO audit_events (id, tenant_id, actor_user_id, action, resource_type, resource_id, metadata_json) VALUES (?, ?, ?, 'media.deleted', 'media_asset', ?, ?)")
        .bind(crypto.randomUUID(), tenantId, identity.userId, assetId, JSON.stringify({ websiteId }))
    ]);
    if (results.some(result => !result.success)) {
      return safeError(503, "MEDIA_DELETE_FAILED", "The image could not be removed. Please try again.");
    }
  }

  const releaseReference = await env.DB.prepare(
    "SELECT 1 AS retained FROM website_release_assets WHERE tenant_id = ? AND website_id = ? AND asset_id = ? LIMIT 1"
  ).bind(tenantId, websiteId, assetId).first();
  if (!releaseReference) {
    try {
      await env.MEDIA.delete(row.storage_key);
    } catch {
      // The soft-deleted row is retained so a retry can safely finish object cleanup.
      return safeError(503, "MEDIA_CLEANUP_PENDING", "The image has been removed from the library. Storage cleanup will be retried.");
    }
  }
  // Release-referenced objects remain in private storage for live pages and rollback.
  return json({ deleted: true, id: assetId, retainedForPublishedReleases: Boolean(releaseReference) });
}
