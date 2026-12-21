import { errorResponse } from "./http.js";
import { renderWebsitePreview } from "./preview.js";

const HOST_PATTERN = /^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?[.])+[a-z]{2,63}$/;

function publicHeaders(contentType, cacheControl) {
  return new Headers({
    "content-type": contentType,
    "cache-control": cacheControl,
    "x-content-type-options": "nosniff",
    "referrer-policy": "strict-origin-when-cross-origin",
    "x-frame-options": "DENY"
  });
}

export async function servePublicWebsite(request, env) {
  if (!env.DB || request.method !== "GET") return null;
  const url = new URL(request.url);
  const hostname = url.hostname.toLowerCase().replace(/[.]$/, "");
  if (!HOST_PATTERN.test(hostname)) return null;

  const row = await env.DB.prepare(
    "SELECT w.id, w.tenant_id, w.name, w.status, w.current_release_id, r.snapshot_json FROM (SELECT tenant_id, website_id, hostname, status, certificate_status, removal_requested_at FROM custom_domains WHERE hostname = ? UNION ALL SELECT tenant_id, website_id, hostname, status, 'active' AS certificate_status, NULL AS removal_requested_at FROM website_subdomains WHERE hostname = ?) d JOIN websites w ON w.tenant_id = d.tenant_id AND w.id = d.website_id JOIN tenants t ON t.id = w.tenant_id JOIN website_releases r ON r.id = w.current_release_id AND r.tenant_id = w.tenant_id AND r.website_id = w.id WHERE d.status = 'active' AND d.certificate_status = 'active' AND d.removal_requested_at IS NULL AND t.status = 'active' AND w.status = 'published' AND r.status = 'active' LIMIT 1"
  ).bind(hostname, hostname).first();
  if (!row) return null;
  if (url.pathname !== "/") {
    return new Response("Not found", { status: 404, headers: publicHeaders("text/plain; charset=utf-8", "no-store") });
  }

  let snapshot;
  try { snapshot = JSON.parse(row.snapshot_json); }
  catch { return errorResponse(503, "PUBLIC_RELEASE_UNAVAILABLE", "This website is temporarily unavailable."); }
  const rows = Object.entries(snapshot).map(([content_key, value]) => ({
    content_key,
    content_json: JSON.stringify(value)
  }));
  const html = renderWebsitePreview(
    { id: row.id, name: row.name },
    rows,
    { publicReleaseId: row.current_release_id }
  );
  return new Response(html, {
    status: 200,
    headers: publicHeaders("text/html; charset=utf-8", "public, max-age=60, s-maxage=300")
  });
}

export async function servePublicReleaseMedia(request, env, releaseId, assetId) {
  if (request.method !== "GET") return errorResponse(405, "METHOD_NOT_ALLOWED", "Method not allowed.");
  if (!env.DB || !env.MEDIA || typeof env.MEDIA.get !== "function") {
    return errorResponse(503, "PUBLIC_MEDIA_UNAVAILABLE", "Website images are temporarily unavailable.");
  }
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(releaseId) || !/^[a-zA-Z0-9_-]{1,128}$/.test(assetId)) {
    return errorResponse(404, "MEDIA_NOT_FOUND", "Image not found.");
  }

  const row = await env.DB.prepare(
    "SELECT a.storage_key, a.mime_type FROM website_release_assets a JOIN website_releases r ON r.id = a.release_id AND r.tenant_id = a.tenant_id AND r.website_id = a.website_id JOIN websites w ON w.id = r.website_id AND w.tenant_id = r.tenant_id JOIN tenants t ON t.id = w.tenant_id WHERE a.release_id = ? AND a.asset_id = ? AND r.status IN ('active','superseded') AND w.current_release_id IS NOT NULL AND w.status = 'published' AND t.status = 'active' LIMIT 1"
  ).bind(releaseId, assetId).first();
  if (!row) return errorResponse(404, "MEDIA_NOT_FOUND", "Image not found.");

  const object = await env.MEDIA.get(row.storage_key);
  if (!object) return errorResponse(404, "MEDIA_NOT_FOUND", "Image not found.");
  return new Response(object.body, {
    status: 200,
    headers: publicHeaders(row.mime_type, "public, max-age=31536000, immutable")
  });
}
