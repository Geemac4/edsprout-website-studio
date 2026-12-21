import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/worker.js";

test("health endpoint is public", async () => {
  const response = await worker.fetch(new Request("https://studio.example/health"), {});
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true, service: "edsprout-website-studio" });
});

test("dashboard assets are served without enabling protected APIs", async () => {
  const env = {
    ASSETS: {
      fetch: async request => new Response("dashboard-shell", { status: 200 })
    }
  };
  const response = await worker.fetch(new Request("https://studio.example/"), env);
  assert.equal(response.status, 200);
  assert.equal(await response.text(), "dashboard-shell");
});

test("protected API fails closed while identity is unconfigured", async () => {
  const response = await worker.fetch(new Request("https://studio.example/api/me"), {});
  assert.equal(response.status, 503);
  const body = await response.json();
  assert.equal(body.error.code, "AUTH_NOT_CONFIGURED");
});

test("Better Auth routes fail closed until D1 and server secrets are configured", async () => {
  const response = await worker.fetch(
    new Request("https://studio.example/api/auth/sign-in/email", { method: "POST" }),
    {}
  );
  assert.equal(response.status, 503);
  assert.equal((await response.json()).error.code, "AUTH_NOT_CONFIGURED");
});


function authenticatedMediaEnv() {
  return {
    APP_BASE_URL: "https://studio.example",
    AUTH: {
      api: {
        getSession: async () => ({
          user: { id: "identity-subject-a", email: "client@example.test", emailVerified: true }
        })
      }
    },
    DB: {
      prepare(sql) {
        return {
          bind(...values) {
            return {
              first: async () => {
                if (sql.includes("SELECT id, email FROM users")) return { id: "user-a", email: "client@example.test" };
                if (sql.includes("SELECT m.role")) return { role: "owner" };
                if (sql.includes("SELECT id FROM websites")) return { id: "site-a" };
                return null;
              },
              all: async () => ({
                results: [{ id: "asset-a", website_id: "site-a", original_name: "logo.png", mime_type: "image/png", byte_size: 128, created_at: "2026-12-21T00:00:00.000Z" }]
              })
            };
          }
        };
      }
    }
  };
}

test("media library list route is connected to authenticated workspace access", async () => {
  const env = authenticatedMediaEnv();
  const response = await worker.fetch(
    new Request("https://studio.example/api/workspaces/tenant-a/websites/site-a/media"),
    env
  );
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.media[0].id, "asset-a");
  assert.equal(body.media[0].name, "logo.png");
});

test("media upload route fails closed until private R2 storage is bound", async () => {
  const env = authenticatedMediaEnv();
  const response = await worker.fetch(
    new Request("https://studio.example/api/workspaces/tenant-a/websites/site-a/media", { method: "POST" }),
    env
  );
  assert.equal(response.status, 503);
  assert.equal((await response.json()).error.code, "MEDIA_NOT_CONFIGURED");
});


function platformAdminGateEnv(isOperator) {
  let adminHandlerCalled = false;
  const env = {
    APP_BASE_URL: "https://studio.example",
    AUTH: {
      api: {
        getSession: async () => ({
          user: { id: "auth-staff-1", email: "staff@edsprout.test", emailVerified: true }
        })
      },
      handler: async () => {
        adminHandlerCalled = true;
        return new Response(JSON.stringify({ accepted: true }), {
          status: 200,
          headers: { "content-type": "application/json" }
        });
      }
    },
    DB: {
      prepare(sql) {
        return {
          bind() {
            return {
              first: async () => {
                if (sql.includes("SELECT id, email FROM users")) {
                  return { id: "eds-staff-1", email: "staff@edsprout.test" };
                }
                if (sql.includes("SELECT 1 AS allowed FROM platform_operators")) {
                  return isOperator ? { allowed: 1 } : null;
                }
                return null;
              }
            };
          }
        };
      }
    }
  };
  return { env, wasAdminHandlerCalled: () => adminHandlerCalled };
}

test("Better Auth admin routes are hidden from authenticated non-operators", async () => {
  const fixture = platformAdminGateEnv(false);
  const response = await worker.fetch(
    new Request("https://studio.example/api/auth/admin/create-user", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "client@example.test" })
    }),
    fixture.env
  );
  assert.equal(response.status, 404);
  assert.equal(fixture.wasAdminHandlerCalled(), false);
});

test("Better Auth admin routes pass the EdSprout platform-operator gate", async () => {
  const fixture = platformAdminGateEnv(true);
  const response = await worker.fetch(
    new Request("https://studio.example/api/auth/admin/create-user", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "client@example.test" })
    }),
    fixture.env
  );
  assert.equal(response.status, 200);
  assert.equal(fixture.wasAdminHandlerCalled(), true);
});


test("client onboarding route is hidden from authenticated non-operators", async () => {
  const fixture = platformAdminGateEnv(false);
  const response = await worker.fetch(
    new Request("https://studio.example/api/platform/clients", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        displayName: "Client",
        email: "client@example.test",
        workspaceName: "Client Workspace",
        workspaceSlug: "client-workspace",
        websiteName: "Client Website",
        websiteSlug: "client-site"
      })
    }),
    fixture.env
  );
  assert.equal(response.status, 404);
});


function releaseRouteEnv(role = "owner") {
  const contentRows = [
    { content_key: "site", content_json: JSON.stringify({ businessName: "Example Business" }) }
  ];
  const env = {
    APP_BASE_URL: "https://studio.example",
    AUTH: { api: { getSession: async () => ({
      user: { id: "auth-client-1", email: "client@example.test", emailVerified: true }
    }) } },
    DB: {
      prepare(sql) {
        return {
          bind(...args) {
            return {
              first: async () => {
                if (sql.includes("SELECT id, email FROM users")) return { id: "client-1", email: "client@example.test" };
                if (sql.includes("SELECT m.role")) return { role };
                if (sql.includes("SELECT id, status, content_version")) return { id: "site-1", status: "draft", content_version: 3, current_release_id: null };
                if (sql.includes("SELECT release_number FROM website_releases WHERE id = ?")) return { release_number: 2 };
                return null;
              },
              all: async () => sql.includes("FROM site_content")
                ? { results: contentRows }
                : { results: [{ id: "release-1", release_number: 1, content_version: 2, status: "prepared", created_at: "2026-12-21T10:00:00.000Z", activated_at: null }] },
              sql, args
            };
          }
        };
      },
      batch: async () => [{ success: true, meta: { changes: 1 } }, { success: true, meta: { changes: 1 } }]
    }
  };
  return env;
}

test("website release history is available only inside the member's workspace", async () => {
  const response = await worker.fetch(
    new Request("https://studio.example/api/workspaces/tenant-a/websites/site-1/releases"),
    releaseRouteEnv("viewer")
  );
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.releases[0].releaseNumber, 1);
});

test("viewers cannot prepare website releases", async () => {
  const response = await worker.fetch(
    new Request("https://studio.example/api/workspaces/tenant-a/websites/site-1/releases", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ expectedVersion: 3 })
    }),
    releaseRouteEnv("viewer")
  );
  assert.equal(response.status, 403);
});

test("editors and owners can prepare a numbered release but it remains private", async () => {
  const response = await worker.fetch(
    new Request("https://studio.example/api/workspaces/tenant-a/websites/site-1/releases", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ expectedVersion: 3 })
    }),
    releaseRouteEnv("owner")
  );
  assert.equal(response.status, 201);
  const body = await response.json();
  assert.equal(body.prepared, true);
  assert.equal(body.release.releaseNumber, 2);
  assert.equal(body.public, false);
});


function activationRouteEnv(role = "owner") {
  return {
    APP_BASE_URL: "https://studio.example",
    AUTH: { api: { getSession: async () => ({
      user: { id: "auth-client-1", email: "client@example.test", emailVerified: true }
    }) } },
    DB: {
      prepare(sql) {
        return { bind() {
          return {
            first: async () => {
              if (sql.includes("SELECT id, email FROM users")) return { id: "client-1", email: "client@example.test" };
              if (sql.includes("SELECT m.role")) return { role };
              if (sql.includes("SELECT r.id, r.release_number")) return {
                id: "release-1", release_number: 1, content_version: 1,
                snapshot_json: JSON.stringify({ site: { businessName: "Example" } }),
                status: "prepared", current_release_id: null, name: "Example"
              };
              return null;
            },
            all: async () => ({ results: [] })
          };
        }};
      },
      batch: async statements => statements.map(() => ({ success: true, meta: { changes: 1 } }))
    },
    MEDIA: { head: async () => null }
  };
}

test("only workspace owners and admins can activate website releases", async () => {
  const denied = await worker.fetch(
    new Request("https://studio.example/api/workspaces/tenant-a/websites/site-1/releases/release-1/activate", { method: "POST" }),
    activationRouteEnv("editor")
  );
  assert.equal(denied.status, 403);
  const allowed = await worker.fetch(
    new Request("https://studio.example/api/workspaces/tenant-a/websites/site-1/releases/release-1/activate", { method: "POST" }),
    activationRouteEnv("owner")
  );
  assert.equal(allowed.status, 200);
  const body = await allowed.json();
  assert.equal(body.activated, true);
  assert.equal(body.public, false);
});


function domainRouteEnv(role = "owner") {
  let inserted = false;
  return {
    APP_BASE_URL: "https://studio.example",
    AUTH: { api: { getSession: async () => ({
      user: { id: "auth-client-1", email: "client@example.test", emailVerified: true }
    }) } },
    DB: {
      prepare(sql) {
        return { bind(...args) {
          return {
            first: async () => {
              if (sql.includes("SELECT id, email FROM users")) return { id: "client-1", email: "client@example.test" };
              if (sql.includes("SELECT m.role")) return { role };
              if (sql.includes("SELECT id FROM websites")) return { id: "site-1" };
              if (sql.includes("COUNT(*) AS total")) return { total: 0 };
              return null;
            },
            all: async () => ({ results: inserted ? [{
              id: "domain-1", hostname: "www.example.com", status: "pending_verification",
              certificate_status: "pending", is_primary: 0, created_at: "2026-12-21T00:00:00.000Z",
              verified_at: null, activated_at: null
            }] : [] })
          };
        }};
      },
      batch: async statements => {
        inserted = true;
        return statements.map(() => ({ success: true, meta: { changes: 1 } }));
      }
    }
  };
}

test("workspace members can view only their website domain list", async () => {
  const response = await worker.fetch(
    new Request("https://studio.example/api/workspaces/tenant-a/websites/site-1/domains"),
    domainRouteEnv("viewer")
  );
  assert.equal(response.status, 200);
  assert.deepEqual((await response.json()).domains, []);
});

test("only owners and admins can reserve a custom domain", async () => {
  const denied = await worker.fetch(
    new Request("https://studio.example/api/workspaces/tenant-a/websites/site-1/domains", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ hostname: "www.example.com" })
    }),
    domainRouteEnv("editor")
  );
  assert.equal(denied.status, 403);

  const allowed = await worker.fetch(
    new Request("https://studio.example/api/workspaces/tenant-a/websites/site-1/domains", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ hostname: "www.example.com" })
    }),
    domainRouteEnv("owner")
  );
  assert.equal(allowed.status, 201);
  const body = await allowed.json();
  assert.equal(body.domain.hostname, "www.example.com");
  assert.match(body.dnsRecord.value, /^edsprout-domain-verification=[a-f0-9]{64}$/);
});


test("unknown hostnames cannot fall through to the EdSprout dashboard assets", async () => {
  let assetsCalled = false;
  const env = {
    APP_BASE_URL: "https://studio.edsprout.example",
    DB: { prepare() { return { bind() { return { first: async () => null }; } }; } },
    ASSETS: { fetch: async () => { assetsCalled = true; return new Response("dashboard"); } }
  };
  const response = await worker.fetch(new Request("https://unclaimed.example.test/"), env);
  assert.equal(response.status, 404);
  assert.equal(assetsCalled, false);
});

test("the configured platform hostname can still serve dashboard assets", async () => {
  const env = {
    APP_BASE_URL: "https://studio.edsprout.example",
    DB: { prepare() { return { bind() { return { first: async () => null }; } }; } },
    ASSETS: { fetch: async () => new Response("dashboard-shell") }
  };
  const response = await worker.fetch(new Request("https://studio.edsprout.example/"), env);
  assert.equal(response.status, 200);
  assert.equal(await response.text(), "dashboard-shell");
});


test("workspace members can read the EdSprout website-address setup state", async () => {
  const env = authenticatedMediaEnv();
  env.PLATFORM_SUBDOMAIN_BASE = "edsprout.test";
  env.PLATFORM_SUBDOMAIN_READY = "true";
  const response = await worker.fetch(
    new Request("https://studio.example/api/workspaces/tenant-a/websites/site-a/subdomain"),
    env
  );
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.available, true);
  assert.equal(body.baseDomain, "edsprout.test");
});

test("only owners and admins can change the EdSprout website address", async () => {
  const env = authenticatedMediaEnv();
  env.PLATFORM_SUBDOMAIN_BASE = "edsprout.test";
  env.PLATFORM_SUBDOMAIN_READY = "true";
  const originalPrepare = env.DB.prepare.bind(env.DB);
  env.DB.prepare = sql => {
    const statement = originalPrepare(sql);
    if (sql.includes("SELECT m.role")) {
      return { bind: (...values) => ({ first: async () => ({ role: "viewer" }) }) };
    }
    return statement;
  };
  const response = await worker.fetch(
    new Request("https://studio.example/api/workspaces/tenant-a/websites/site-a/subdomain", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ slug: "client-a" })
    }),
    env
  );
  assert.equal(response.status, 403);
});


test("platform dashboard responses include browser security headers", async () => {
  const env = {
    APP_BASE_URL: "https://studio.example",
    ASSETS: { fetch: async () => new Response("dashboard-shell") }
  };
  const response = await worker.fetch(new Request("https://studio.example/"), env);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("x-content-type-options"), "nosniff");
  assert.equal(response.headers.get("x-frame-options"), "DENY");
  assert.equal(response.headers.get("referrer-policy"), "strict-origin-when-cross-origin");
  assert.equal(response.headers.get("permissions-policy"), "camera=(), microphone=(), geolocation=()");
  assert.equal(response.headers.get("strict-transport-security"), "max-age=31536000");
});

test("platform API JSON responses include browser security headers", async () => {
  const response = await worker.fetch(new Request("https://studio.example/health"), {});
  assert.equal(response.headers.get("x-content-type-options"), "nosniff");
  assert.equal(response.headers.get("x-frame-options"), "DENY");
  assert.equal(response.headers.get("referrer-policy"), "strict-origin-when-cross-origin");
});


function publicWebsiteEnv() {
  const snapshot = {
    site: { businessName: "Public Test Business", tagline: "A safe test website" },
    theme: { primary: "#123456" }
  };
  return {
    APP_BASE_URL: "https://studio.example",
    DB: {
      prepare(sql) {
        return {
          bind(...values) {
            return {
              first: async () => {
                if (sql.includes("FROM custom_domains")) return {
                  id: "domain-1", tenant_id: "tenant-1", name: "Public Test Business",
                  status: "published", current_release_id: "release-1",
                  snapshot_json: JSON.stringify(snapshot)
                };
                if (sql.includes("FROM website_release_assets")) return {
                  storage_key: "tenant/tenant-1/website/site-1/public-test",
                  mime_type: "image/png"
                };
                return null;
              }
            };
          }
        };
      }
    },
    MEDIA: {
      get: async () => ({ body: new Blob([Uint8Array.from([1, 2, 3])]).stream() })
    }
  };
}

test("published customer websites receive browser security headers", async () => {
  const response = await worker.fetch(
    new Request("https://www.customer.example/"),
    publicWebsiteEnv()
  );
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("x-content-type-options"), "nosniff");
  assert.equal(response.headers.get("x-frame-options"), "DENY");
  assert.equal(response.headers.get("referrer-policy"), "strict-origin-when-cross-origin");
  assert.equal(response.headers.get("permissions-policy"), "camera=(), microphone=(), geolocation=()");
  assert.equal(response.headers.get("strict-transport-security"), "max-age=31536000");
});

test("published customer media receives browser security headers", async () => {
  const response = await worker.fetch(
    new Request("https://www.customer.example/__edsprout/media/release-1/asset-1"),
    publicWebsiteEnv()
  );
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("x-content-type-options"), "nosniff");
  assert.equal(response.headers.get("x-frame-options"), "DENY");
  assert.equal(response.headers.get("referrer-policy"), "strict-origin-when-cross-origin");
  assert.equal(response.headers.get("strict-transport-security"), "max-age=31536000");
});
