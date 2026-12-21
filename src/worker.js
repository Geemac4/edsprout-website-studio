import { json, errorResponse, secureResponse } from "./http.js";
import { requireIdentity } from "./identity.js";
import { createAuth } from "./auth.js";
import { getMembership, canEdit, isPlatformOperator } from "./access.js";
import { validateContentItems } from "./content-schema.js";
import { listMedia, uploadMedia, getMedia, deleteMedia } from "./media-api.js";
import { getWebsitePreview } from "./preview.js";
import { provisionClientWorkspace } from "./client-provisioning.js";
import { prepareWebsiteRelease, listWebsiteReleases, activateWebsiteRelease } from "./publishing.js";
import { servePublicWebsite, servePublicReleaseMedia } from "./public-site.js";
import { isCloudflareConfigured } from "./cloudflare-saas.js";
import { listWebsiteDomains, addWebsiteDomain, verifyWebsiteDomain, removeWebsiteDomain, provisionCloudflareDomain, refreshCloudflareDomain } from "./domain-api.js";
import { getWebsiteSubdomain, setWebsiteSubdomain, removeWebsiteSubdomain } from "./subdomains.js";

const validSlug = value => typeof value === "string" && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value) && value.length <= 60;

function isPlatformHost(url, env) {
  try {
    return new URL(env.APP_BASE_URL).host.toLowerCase() === url.host.toLowerCase();
  } catch {
    return false;
  }
}

export default {
  async fetch(request, env, ctx) {
    try {
      const url = new URL(request.url);
      if (request.method === "GET" && url.pathname === "/health") {
        return json({ ok: true, service: "edsprout-website-studio" });
      }

      // Public release assets and active customer hostnames are resolved before the dashboard fallback.
      const publicMediaMatch = url.pathname.match(/^[/]__edsprout[/]media[/]([a-zA-Z0-9_-]+)[/]([a-zA-Z0-9_-]+)$/);
      if (publicMediaMatch) return secureResponse(await servePublicReleaseMedia(request, env, publicMediaMatch[1], publicMediaMatch[2]), request);
      if (request.method === "GET" && env.DB) {
        const publicSite = await servePublicWebsite(request, env);
        if (publicSite) return secureResponse(publicSite, request);
      }
      // Unknown customer hostnames must never fall through to the platform dashboard or API.
      // Public release media is handled above; public website requests are handled by servePublicWebsite.
      if (env.DB && !isPlatformHost(url, env)) {
        return errorResponse(404, "SITE_NOT_FOUND", "Website not found.");
      }

      // Static dashboard assets are public; all customer data APIs remain protected.
      if (!url.pathname.startsWith("/api/") && env.ASSETS) {
        return secureResponse(await env.ASSETS.fetch(request), request);
      }

      const auth = env.AUTH || createAuth(env, ctx);
      if (url.pathname === "/api/auth" || url.pathname.startsWith("/api/auth/")) {
        if (!auth) return errorResponse(503, "AUTH_NOT_CONFIGURED", "Authentication is not configured yet.");

        // Better Auth's administrative endpoints are additionally gated by
        // EdSprout's own active platform-operator directory. The plugin's
        // least-privilege role then limits those operators to account creation.
        if (url.pathname.startsWith("/api/auth/admin/")) {
          const staffIdentity = await requireIdentity(request, env, auth);
          if (!(await isPlatformOperator(env.DB, staffIdentity.userId))) {
            return errorResponse(404, "NOT_FOUND", "Route not found.");
          }
        }
        return secureResponse(await auth.handler(request), request);
      }

      const identity = await requireIdentity(request, env, auth);
      if (url.pathname === "/api/me" && request.method === "GET") {
        return json({ user: { id: identity.userId, email: identity.email } });
      }

      // Platform administration is a separate global privilege, never a tenant role.
      if (url.pathname.startsWith("/api/platform/")) {
        if (!(await isPlatformOperator(env.DB, identity.userId))) {
          return errorResponse(404, "NOT_FOUND", "Route not found.");
        }

        if (url.pathname === "/api/platform/clients" && request.method === "POST") {
          let body;
          try { body = await request.json(); } catch {
            return errorResponse(400, "INVALID_JSON", "Request body must be valid JSON.");
          }
          const result = await provisionClientWorkspace(
            env.DB,
            auth,
            body,
            identity.userId,
            env.APP_BASE_URL,
            request.headers
          );
          if (result.status >= 400) {
            return errorResponse(result.status, result.body.error, result.body.message);
          }
          return json(result.body, result.status);
        }

        if (url.pathname === "/api/platform/workspaces" && request.method === "GET") {
          const rows = await env.DB.prepare(
            "SELECT t.id, t.name, t.slug, t.status, t.created_at, COUNT(DISTINCT w.id) AS website_count, COUNT(DISTINCT m.user_id) AS member_count FROM tenants t LEFT JOIN websites w ON w.tenant_id = t.id LEFT JOIN memberships m ON m.tenant_id = t.id GROUP BY t.id ORDER BY t.created_at DESC"
          ).all();
          return json({ workspaces: rows.results ?? [] });
        }

        if (url.pathname === "/api/platform/workspaces" && request.method === "POST") {
          let body;
          try { body = await request.json(); } catch { return errorResponse(400, "INVALID_JSON", "Request body must be valid JSON."); }
          const { name, slug, ownerUserId, websiteName, websiteSlug } = body ?? {};
          if (typeof name !== "string" || !name.trim() || name.trim().length > 120 ||
              !validSlug(slug) || typeof ownerUserId !== "string" || !ownerUserId.trim() ||
              typeof websiteName !== "string" || !websiteName.trim() || websiteName.trim().length > 120 ||
              !validSlug(websiteSlug)) {
            return errorResponse(400, "INVALID_INPUT", "Provide a workspace name, valid slug, existing owner user ID, website name and valid website slug.");
          }
          const owner = await env.DB.prepare(
            "SELECT id FROM users WHERE id = ? AND status = 'active'"
          ).bind(ownerUserId).first();
          if (!owner) return errorResponse(400, "OWNER_NOT_FOUND", "The selected owner account does not exist or is inactive.");
          const duplicate = await env.DB.prepare(
            "SELECT 1 AS found FROM tenants WHERE slug = ?"
          ).bind(slug).first();
          if (duplicate) return errorResponse(409, "SLUG_IN_USE", "That workspace slug is already in use.");

          const tenantId = crypto.randomUUID();
          const websiteId = crypto.randomUUID();
          const now = new Date().toISOString();
          const statements = [
            env.DB.prepare("INSERT INTO tenants (id, name, slug, created_at, updated_at) VALUES (?, ?, ?, ?, ?)")
              .bind(tenantId, name.trim(), slug, now, now),
            env.DB.prepare("INSERT INTO memberships (tenant_id, user_id, role) VALUES (?, ?, 'owner')")
              .bind(tenantId, ownerUserId),
            env.DB.prepare("INSERT INTO websites (id, tenant_id, name, slug, status, created_at, updated_at) VALUES (?, ?, ?, ?, 'draft', ?, ?)")
              .bind(websiteId, tenantId, websiteName.trim(), websiteSlug, now, now),
            env.DB.prepare("INSERT INTO audit_events (id, tenant_id, actor_user_id, action, resource_type, resource_id, metadata_json) VALUES (?, ?, ?, 'workspace.created', 'tenant', ?, ?)")
              .bind(crypto.randomUUID(), tenantId, identity.userId, tenantId, JSON.stringify({ ownerUserId, websiteId }))
          ];
          const results = await env.DB.batch(statements);
          if (results.some(result => !result.success || result.meta?.changes !== 1)) {
            return errorResponse(409, "WORKSPACE_CREATE_FAILED", "The workspace could not be created. Check that its identifiers are unique and try again.");
          }
          return json({ created: true, workspace: { id: tenantId, name: name.trim(), slug, ownerUserId }, website: { id: websiteId, name: websiteName.trim(), slug: websiteSlug, status: "draft" } }, 201);
        }
      }

      if (url.pathname === "/api/workspaces" && request.method === "GET") {
        const rows = await env.DB.prepare(
          "SELECT t.id, t.name, t.slug, m.role FROM memberships m JOIN tenants t ON t.id = m.tenant_id JOIN users u ON u.id = m.user_id WHERE m.user_id = ? AND t.status = 'active' AND u.status = 'active' ORDER BY t.name"
        ).bind(identity.userId).all();
        return json({ workspaces: rows.results ?? [] });
      }

      const workspaceMatch = url.pathname.match(/^\/api\/workspaces\/([a-zA-Z0-9_-]+)\/websites$/);
      if (workspaceMatch && request.method === "GET") {
        const [, tenantId] = workspaceMatch;
        const membership = await getMembership(env.DB, tenantId, identity.userId);
        if (!membership) return errorResponse(404, "WORKSPACE_NOT_FOUND", "Workspace not found.");
        const rows = await env.DB.prepare(
          "SELECT id, name, slug, status, content_version, updated_at FROM websites WHERE tenant_id = ? ORDER BY updated_at DESC"
        ).bind(tenantId).all();
        return json({ websites: rows.results ?? [] });
      }


      const subdomainMatch = url.pathname.match(/^[/]api[/]workspaces[/]([a-zA-Z0-9_-]+)[/]websites[/]([a-zA-Z0-9_-]+)[/]subdomain$/);
      if (subdomainMatch) {
        const [, tenantId, websiteId] = subdomainMatch;
        const membership = await getMembership(env.DB, tenantId, identity.userId);
        if (!membership) return errorResponse(404, "WORKSPACE_NOT_FOUND", "Workspace not found.");
        const website = await env.DB.prepare("SELECT id FROM websites WHERE tenant_id = ? AND id = ?").bind(tenantId, websiteId).first();
        if (!website) return errorResponse(404, "WEBSITE_NOT_FOUND", "Website not found.");
        if (request.method === "GET") {
          return json(await getWebsiteSubdomain(env.DB, tenantId, websiteId, env));
        }
        if (!["owner", "admin"].includes(membership.role)) {
          return errorResponse(403, "FORBIDDEN", "Only workspace owners and administrators can manage the EdSprout website address.");
        }
        if (request.method === "POST") {
          let body;
          try { body = await request.json(); } catch { return errorResponse(400, "INVALID_JSON", "Request body must be valid JSON."); }
          const result = await setWebsiteSubdomain(env.DB, env, { tenantId, websiteId, userId: identity.userId, slug: body?.slug });
          if (result.response) return result.response;
          return json(result, 201);
        }
        if (request.method === "DELETE") {
          const current = await getWebsiteSubdomain(env.DB, tenantId, websiteId, env);
          if (!current.subdomain) return errorResponse(404, "SUBDOMAIN_NOT_FOUND", "EdSprout website address not found.");
          const result = await removeWebsiteSubdomain(env.DB, { tenantId, websiteId, subdomainId: current.subdomain.id, userId: identity.userId });
          if (result.response) return result.response;
          return json(result);
        }
      }

      const domainsMatch = url.pathname.match(/^[/]api[/]workspaces[/]([a-zA-Z0-9_-]+)[/]websites[/]([a-zA-Z0-9_-]+)[/]domains(?:[/]([a-zA-Z0-9_-]+)(?:[/](verify|provision|refresh))?)?$/);
      if (domainsMatch) {
        const [, tenantId, websiteId, domainId, verifyAction] = domainsMatch;
        const membership = await getMembership(env.DB, tenantId, identity.userId);
        if (!membership) return errorResponse(404, "WORKSPACE_NOT_FOUND", "Workspace not found.");
        const website = await env.DB.prepare("SELECT id FROM websites WHERE tenant_id = ? AND id = ?").bind(tenantId, websiteId).first();
        if (!website) return errorResponse(404, "WEBSITE_NOT_FOUND", "Website not found.");
        if (request.method === "GET" && !domainId) {
          return json({ domains: await listWebsiteDomains(env.DB, tenantId, websiteId, ["owner", "admin"].includes(membership.role)), providerSetupAvailable: isCloudflareConfigured(env) });
        }
        if (!["owner", "admin"].includes(membership.role)) {
          return errorResponse(403, "FORBIDDEN", "Only workspace owners and administrators can manage website domains.");
        }
        if (request.method === "POST" && !domainId) {
          let body;
          try { body = await request.json(); } catch { return errorResponse(400, "INVALID_JSON", "Request body must be valid JSON."); }
          const reservedHostnames = [env.PLATFORM_SUBDOMAIN_BASE, env.CLOUDFLARE_SAAS_TARGET];
          try { reservedHostnames.push(new URL(env.APP_BASE_URL).hostname); } catch { /* APP_BASE_URL validation is handled during deployment */ }
          const result = await addWebsiteDomain(env.DB, { tenantId, websiteId, userId: identity.userId, hostname: body?.hostname, reservedHostnames });
          if (result.response) return result.response;
          return json(result, 201);
        }
        if (request.method === "POST" && domainId && verifyAction === "verify") {
          const result = await verifyWebsiteDomain(env.DB, { tenantId, websiteId, domainId, userId: identity.userId });
          if (result.response) return result.response;
          return json(result);
        }
        if (request.method === "POST" && domainId && verifyAction === "provision") {
          const result = await provisionCloudflareDomain(env.DB, env, { tenantId, websiteId, domainId, userId: identity.userId });
          if (result.response) return result.response;
          return json(result);
        }
        if (request.method === "POST" && domainId && verifyAction === "refresh") {
          const result = await refreshCloudflareDomain(env.DB, env, { tenantId, websiteId, domainId, userId: identity.userId });
          if (result.response) return result.response;
          return json(result);
        }
        if (request.method === "DELETE" && domainId && !verifyAction) {
          const result = await removeWebsiteDomain(env.DB, env, { tenantId, websiteId, domainId, userId: identity.userId });
          if (result.response) return result.response;
          return json(result);
        }
      }

      const releasesMatch = url.pathname.match(/^\/api\/workspaces\/([a-zA-Z0-9_-]+)\/websites\/([a-zA-Z0-9_-]+)\/releases$/);
      if (releasesMatch) {
        const [, tenantId, websiteId] = releasesMatch;
        const membership = await getMembership(env.DB, tenantId, identity.userId);
        if (!membership) return errorResponse(404, "WORKSPACE_NOT_FOUND", "Workspace not found.");
        if (request.method === "GET") {
          return json({ releases: await listWebsiteReleases(env.DB, tenantId, websiteId) });
        }
        if (request.method === "POST") {
          if (!canEdit(membership.role)) return errorResponse(403, "FORBIDDEN", "You do not have permission to prepare a website release.");
          let body;
          try { body = await request.json(); } catch { return errorResponse(400, "INVALID_JSON", "Request body must be valid JSON."); }
          const release = await prepareWebsiteRelease(env.DB, { tenantId, websiteId, userId: identity.userId, expectedVersion: body?.expectedVersion });
          return json({ prepared: true, release, public: false }, 201);
        }
      }
      const activateMatch = url.pathname.match(/^[/]api[/]workspaces[/]([a-zA-Z0-9_-]+)[/]websites[/]([a-zA-Z0-9_-]+)[/]releases[/]([a-zA-Z0-9_-]+)[/]activate$/);
      if (activateMatch && request.method === "POST") {
        const [, tenantId, websiteId, releaseId] = activateMatch;
        const membership = await getMembership(env.DB, tenantId, identity.userId);
        if (!membership) return errorResponse(404, "WORKSPACE_NOT_FOUND", "Workspace not found.");
        if (!["owner", "admin"].includes(membership.role)) return errorResponse(403, "FORBIDDEN", "Only workspace owners and administrators can publish a website.");
        const release = await activateWebsiteRelease(env.DB, env.MEDIA, { tenantId, websiteId, releaseId, userId: identity.userId });
        const domain = await env.DB.prepare("SELECT hostname FROM custom_domains WHERE tenant_id = ? AND website_id = ? AND status = 'active' AND certificate_status = 'active' LIMIT 1").bind(tenantId, websiteId).first();
        return json({ activated: true, public: Boolean(domain), hostname: domain?.hostname ?? null, release });
      }
      const previewMatch = url.pathname.match(/^\/api\/workspaces\/([a-zA-Z0-9_-]+)\/websites\/([a-zA-Z0-9_-]+)\/preview$/);
      if (previewMatch && request.method === "GET") {
        const [, tenantId, websiteId] = previewMatch;
        return await getWebsitePreview(env.DB, identity, tenantId, websiteId);
      }

      const mediaMatch = url.pathname.match(/^\/api\/workspaces\/([a-zA-Z0-9_-]+)\/websites\/([a-zA-Z0-9_-]+)\/media(?:\/([a-zA-Z0-9_-]+))?$/);
      if (mediaMatch) {
        const [, tenantId, websiteId, assetId] = mediaMatch;
        if (!assetId && request.method === "GET") return await listMedia(request, env, identity, tenantId, websiteId);
        if (!assetId && request.method === "POST") return await uploadMedia(request, env, identity, tenantId, websiteId);
        if (assetId && request.method === "GET") return await getMedia(request, env, identity, tenantId, websiteId, assetId);
        if (assetId && request.method === "DELETE") return await deleteMedia(request, env, identity, tenantId, websiteId, assetId);
      }

      const match = url.pathname.match(/^\/api\/workspaces\/([a-zA-Z0-9_-]+)\/websites\/([a-zA-Z0-9_-]+)\/content$/);
      if (match && request.method === "GET") {
        const [, tenantId, websiteId] = match;
        const membership = await getMembership(env.DB, tenantId, identity.userId);
        if (!membership) return errorResponse(404, "WORKSPACE_NOT_FOUND", "Workspace not found.");
        const site = await env.DB.prepare(
          "SELECT id, name, slug, status, content_version FROM websites WHERE tenant_id = ? AND id = ?"
        ).bind(tenantId, websiteId).first();
        if (!site) return errorResponse(404, "WEBSITE_NOT_FOUND", "Website not found.");
        const rows = await env.DB.prepare(
          "SELECT content_key, content_json, updated_at FROM site_content WHERE tenant_id = ? AND website_id = ? ORDER BY content_key"
        ).bind(tenantId, websiteId).all();
        return json({ website: site, content: rows.results ?? [] });
      }

      if (match && request.method === "PUT") {
        const [, tenantId, websiteId] = match;
        const membership = await getMembership(env.DB, tenantId, identity.userId);
        if (!membership) return errorResponse(404, "WORKSPACE_NOT_FOUND", "Workspace not found.");
        if (!canEdit(membership.role)) return errorResponse(403, "FORBIDDEN", "You do not have permission to edit this website.");

        let body;
        try { body = await request.json(); } catch { return errorResponse(400, "INVALID_JSON", "Request body must be valid JSON."); }
        if (!Number.isInteger(body?.expectedVersion)) {
          return errorResponse(400, "INVALID_INPUT", "Provide a valid expectedVersion.");
        }
        const contentProblem = validateContentItems(body?.content);
        if (contentProblem) {
          const tooLarge = contentProblem.includes("under 1 MB");
          return errorResponse(tooLarge ? 413 : 400, tooLarge ? "CONTENT_TOO_LARGE" : "INVALID_CONTENT", contentProblem);
        }

        const current = await env.DB.prepare(
          "SELECT content_version FROM websites WHERE tenant_id = ? AND id = ?"
        ).bind(tenantId, websiteId).first();
        if (!current) return errorResponse(404, "WEBSITE_NOT_FOUND", "Website not found.");
        if (current.content_version !== body.expectedVersion) {
          return errorResponse(409, "VERSION_CONFLICT", "This website changed since you opened it. Reload before saving.", { currentVersion: current.content_version });
        }

        const nextVersion = current.content_version + 1;
        const now = new Date().toISOString();
        const writeId = crypto.randomUUID();
        const statements = [
          env.DB.prepare("UPDATE websites SET content_version = ?, updated_at = ?, last_write_id = ? WHERE tenant_id = ? AND id = ? AND content_version = ?")
            .bind(nextVersion, now, writeId, tenantId, websiteId, body.expectedVersion),
          ...body.content.map(item => env.DB.prepare(
            "INSERT INTO site_content (tenant_id, website_id, content_key, content_json, updated_by, updated_at) SELECT ?, ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM websites WHERE tenant_id = ? AND id = ? AND last_write_id = ?) ON CONFLICT(tenant_id, website_id, content_key) DO UPDATE SET content_json=excluded.content_json, updated_by=excluded.updated_by, updated_at=excluded.updated_at"
          ).bind(tenantId, websiteId, item.key, item.value, identity.userId, now, tenantId, websiteId, writeId)),
          env.DB.prepare("INSERT INTO audit_events (id, tenant_id, actor_user_id, action, resource_type, resource_id, metadata_json) SELECT ?, ?, ?, 'content.updated', 'website', ?, ? WHERE EXISTS (SELECT 1 FROM websites WHERE tenant_id = ? AND id = ? AND last_write_id = ?)")
            .bind(crypto.randomUUID(), tenantId, identity.userId, websiteId, JSON.stringify({ keys: body.content.map(x => x.key), version: nextVersion }), tenantId, websiteId, writeId)
        ];
        const results = await env.DB.batch(statements);
        const versionUpdate = results[0];
        if (!versionUpdate.success || versionUpdate.meta?.changes !== 1 || results.slice(1).some(result => !result.success || result.meta?.changes !== 1)) {
          return errorResponse(409, "VERSION_CONFLICT", "This website changed while you were saving. Reload before trying again.");
        }
        return json({ saved: true, version: nextVersion });
      }

      if (env.ASSETS) return env.ASSETS.fetch(request);
      return errorResponse(404, "NOT_FOUND", "Route not found.");
    } catch (error) {
      if (error?.status && error?.code) return errorResponse(error.status, error.code, error.message);
      console.error("Unhandled request failure", error);
      return errorResponse(500, "INTERNAL_ERROR", "An unexpected server error occurred.");
    }
  }
};
