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
