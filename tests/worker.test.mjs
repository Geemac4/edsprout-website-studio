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
