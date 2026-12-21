import { errorResponse } from "./http.js";
import { normalizeHostname } from "./domain-validation.js";

const RESERVED_LABELS = new Set([
  "www", "api", "app", "admin", "studio", "mail", "ftp", "cdn", "static",
  "assets", "support", "help", "billing", "status", "auth", "login", "dashboard",
  "customers", "origin", "platform", "portal", "docs", "blog"
]);

export function getPlatformSubdomainConfig(env) {
  let baseDomain = null;
  try {
    if (typeof env?.PLATFORM_SUBDOMAIN_BASE === "string" && env.PLATFORM_SUBDOMAIN_BASE.trim()) {
      baseDomain = normalizeHostname(env.PLATFORM_SUBDOMAIN_BASE);
    }
  } catch {
    baseDomain = null;
  }
  return {
    baseDomain,
    available: Boolean(baseDomain && env?.PLATFORM_SUBDOMAIN_READY === "true")
  };
}

export function buildPlatformSubdomainHostname(slug, baseDomain) {
  if (typeof slug !== "string") {
    throw new TypeError("Choose a short website address.");
  }
  const normalizedSlug = slug.trim().toLowerCase().replace(/\s+/g, "-").replace(/-+/g, "-");
  if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(normalizedSlug)) {
    throw new TypeError("Use lowercase letters, numbers and hyphens. Do not start or end with a hyphen.");
  }
  if (RESERVED_LABELS.has(normalizedSlug)) {
    throw new TypeError("That address is reserved by EdSprout. Choose another name.");
  }
  const base = normalizeHostname(baseDomain);
  const hostname = normalizedSlug + "." + base;
  if (hostname.length > 253) {
    throw new TypeError("That website address is too long.");
  }
  return { slug: normalizedSlug, hostname };
}

export async function getWebsiteSubdomain(db, tenantId, websiteId, env) {
  const row = await db.prepare(
    "SELECT id, slug, hostname, status, created_at, updated_at FROM website_subdomains WHERE tenant_id = ? AND website_id = ? LIMIT 1"
  ).bind(tenantId, websiteId).first();
  const config = getPlatformSubdomainConfig(env);
  return {
    available: config.available,
    baseDomain: config.baseDomain,
    subdomain: row ? {
      id: row.id,
      slug: row.slug,
      hostname: row.hostname,
      url: "https://" + row.hostname,
      status: row.status,
      createdAt: row.created_at,
      updatedAt: row.updated_at
    } : null
  };
}

export async function setWebsiteSubdomain(db, env, input) {
  const config = getPlatformSubdomainConfig(env);
  if (!config.available) {
    return { response: errorResponse(503, "PLATFORM_SUBDOMAINS_NOT_READY", "EdSprout website addresses are not enabled until the platform domain and wildcard hosting are ready.") };
  }

  let address;
  try {
    address = buildPlatformSubdomainHostname(input.slug, config.baseDomain);
  } catch (error) {
    return { response: errorResponse(400, "INVALID_SUBDOMAIN", error.message) };
  }

  const existing = await db.prepare(
    "SELECT id, hostname FROM website_subdomains WHERE tenant_id = ? AND website_id = ?"
  ).bind(input.tenantId, input.websiteId).first();
  const id = existing?.id ?? crypto.randomUUID();
  const now = new Date().toISOString();
  const write = existing
    ? db.prepare("UPDATE website_subdomains SET slug = ?, hostname = ?, updated_at = ? WHERE id = ? AND tenant_id = ? AND website_id = ? AND EXISTS (SELECT 1 FROM memberships WHERE tenant_id = ? AND user_id = ? AND role IN ('owner','admin'))")
        .bind(address.slug, address.hostname, now, id, input.tenantId, input.websiteId, input.tenantId, input.userId)
    : db.prepare("INSERT INTO website_subdomains (id, tenant_id, website_id, slug, hostname, status, created_by, created_at, updated_at) SELECT ?, ?, ?, ?, ?, 'active', ?, ?, ? WHERE EXISTS (SELECT 1 FROM websites WHERE tenant_id = ? AND id = ?) AND EXISTS (SELECT 1 FROM memberships WHERE tenant_id = ? AND user_id = ? AND role IN ('owner','admin'))")
        .bind(id, input.tenantId, input.websiteId, address.slug, address.hostname, input.userId, now, now, input.tenantId, input.websiteId, input.tenantId, input.userId);

  try {
    const results = await db.batch([
      write,
      db.prepare("INSERT INTO audit_events (id, tenant_id, actor_user_id, action, resource_type, resource_id, metadata_json) SELECT ?, ?, ?, ?, 'website_subdomain', ?, ? WHERE EXISTS (SELECT 1 FROM website_subdomains WHERE id = ? AND tenant_id = ? AND website_id = ?)")
        .bind(crypto.randomUUID(), input.tenantId, input.userId, existing ? "subdomain.updated" : "subdomain.created", id, JSON.stringify({ hostname: address.hostname }), id, input.tenantId, input.websiteId)
    ]);
    if (results.some(result => !result.success) || results[0]?.meta?.changes !== 1) {
      return { response: errorResponse(409, "SUBDOMAIN_SAVE_FAILED", "The website address could not be saved. Refresh and try again.") };
    }
  } catch (error) {
    if (/UNIQUE|constraint|hostname already reserved/i.test(error?.message ?? "")) {
      return { response: errorResponse(409, "SUBDOMAIN_ALREADY_CLAIMED", "That website address is already in use. Choose another address.") };
    }
    throw error;
  }

  return { subdomain: { id, ...address, url: "https://" + address.hostname, status: "active" } };
}

export async function removeWebsiteSubdomain(db, input) {
  const row = await db.prepare(
    "SELECT id, hostname FROM website_subdomains WHERE id = ? AND tenant_id = ? AND website_id = ?"
  ).bind(input.subdomainId, input.tenantId, input.websiteId).first();
  if (!row) return { response: errorResponse(404, "SUBDOMAIN_NOT_FOUND", "EdSprout website address not found.") };
  const results = await db.batch([
    db.prepare("INSERT INTO audit_events (id, tenant_id, actor_user_id, action, resource_type, resource_id, metadata_json) SELECT ?, ?, ?, 'subdomain.removed', 'website_subdomain', ?, ? WHERE EXISTS (SELECT 1 FROM website_subdomains WHERE id = ? AND tenant_id = ? AND website_id = ?)")
      .bind(crypto.randomUUID(), input.tenantId, input.userId, row.id, JSON.stringify({ hostname: row.hostname }), row.id, input.tenantId, input.websiteId),
    db.prepare("DELETE FROM website_subdomains WHERE id = ? AND tenant_id = ? AND website_id = ? AND EXISTS (SELECT 1 FROM memberships WHERE tenant_id = ? AND user_id = ? AND role IN ('owner','admin'))")
      .bind(row.id, input.tenantId, input.websiteId, input.tenantId, input.userId)
  ]);
  if (results.some(result => !result.success) || results[1]?.meta?.changes !== 1) {
    return { response: errorResponse(409, "SUBDOMAIN_REMOVE_FAILED", "The website address could not be removed. Refresh and try again.") };
  }
  return { removed: true };
}
