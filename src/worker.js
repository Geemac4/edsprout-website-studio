import { json, errorResponse } from "./http.js";
import { requireIdentity } from "./identity.js";
import { getMembership, canEdit } from "./access.js";

export default {
  async fetch(request, env) {
    try {
      const url = new URL(request.url);
      if (request.method === "GET" && url.pathname === "/health") {
        return json({ ok: true, service: "edsprout-website-studio" });
      }

      // Static dashboard assets are public; all customer data APIs remain protected.
      if (!url.pathname.startsWith("/api/") && env.ASSETS) {
        return env.ASSETS.fetch(request);
      }

      // Identity verification is delegated to a configured, managed identity
      // integration. Until configured, all protected routes fail closed.
      const identity = await requireIdentity(request, env);
      if (url.pathname === "/api/me" && request.method === "GET") {
        return json({ user: { id: identity.userId, email: identity.email } });
      }

      if (url.pathname === "/api/workspaces" && request.method === "GET") {
        const rows = await env.DB.prepare(
          "SELECT t.id, t.name, t.slug, m.role FROM memberships m JOIN tenants t ON t.id = m.tenant_id JOIN users u ON u.id = m.user_id WHERE m.user_id = ? AND t.status = 'active' AND u.status = 'active' ORDER BY t.name"
        ).bind(identity.userId).all();
        return json({ workspaces: rows.results ?? [] });
      }

      const workspaceMatch = url.pathname.match(/^\\/api\\/workspaces\\/([a-zA-Z0-9_-]+)\\/websites$/);
      if (workspaceMatch && request.method === "GET") {
        const [, tenantId] = workspaceMatch;
        const membership = await getMembership(env.DB, tenantId, identity.userId);
        if (!membership) return errorResponse(404, "WORKSPACE_NOT_FOUND", "Workspace not found.");
        const rows = await env.DB.prepare(
          "SELECT id, name, slug, status, content_version, updated_at FROM websites WHERE tenant_id = ? ORDER BY updated_at DESC"
        ).bind(tenantId).all();
        return json({ websites: rows.results ?? [] });
      }

      const match = url.pathname.match(/^\/api\/workspaces\/([a-zA-Z0-9_-]+)\/websites\/([a-zA-Z0-9_-]+)\/content$/);
      if (match && request.method === "GET") {
        const [, tenantId, websiteId] = match;
        const membership = await getMembership(env.DB, tenantId, identity.userId);
        if (!membership) return errorResponse(404, "WORKSPACE_NOT_FOUND", "Workspace not found.");
        const rows = await env.DB.prepare(
          "SELECT content_key, content_json, updated_at FROM site_content WHERE tenant_id = ? AND website_id = ? ORDER BY content_key"
        ).bind(tenantId, websiteId).all();
        const site = await env.DB.prepare(
          "SELECT id, name, slug, status, content_version FROM websites WHERE tenant_id = ? AND id = ?"
        ).bind(tenantId, websiteId).first();
        if (!site) return errorResponse(404, "WEBSITE_NOT_FOUND", "Website not found.");
        return json({ website: site, content: rows.results ?? [] });
      }

      if (match && request.method === "PUT") {
        const [, tenantId, websiteId] = match;
        const membership = await getMembership(env.DB, tenantId, identity.userId);
        if (!membership) return errorResponse(404, "WORKSPACE_NOT_FOUND", "Workspace not found.");
        if (!canEdit(membership.role)) return errorResponse(403, "FORBIDDEN", "You do not have permission to edit this website.");

        let body;
        try { body = await request.json(); } catch { return errorResponse(400, "INVALID_JSON", "Request body must be valid JSON."); }
        if (!Number.isInteger(body?.expectedVersion) || !Array.isArray(body?.content) || body.content.length < 1 || body.content.length > 100) {
          return errorResponse(400, "INVALID_INPUT", "Provide expectedVersion and a content array containing 1 to 100 items.");
        }
        const contentKeys = new Set();
        let totalContentBytes = 0;
        for (const item of body.content) {
          if (typeof item?.key !== "string" || !/^[a-zA-Z0-9_.-]{1,100}$/.test(item.key) ||
              typeof item.value !== "string" || item.value.length > 100000) {
            return errorResponse(400, "INVALID_CONTENT", "Each item needs a valid key and JSON text value.");
          }
          if (contentKeys.has(item.key)) return errorResponse(400, "DUPLICATE_CONTENT_KEY", "Each content key may appear only once.");
          contentKeys.add(item.key);
          totalContentBytes += new TextEncoder().encode(item.value).length;
          if (totalContentBytes > 1000000) return errorResponse(413, "CONTENT_TOO_LARGE", "The combined content payload must be under 1 MB.");
          try { JSON.parse(item.value); } catch { return errorResponse(400, "INVALID_CONTENT", "Content values must be valid JSON text."); }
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
