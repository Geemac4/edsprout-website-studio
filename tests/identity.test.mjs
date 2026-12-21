import test from "node:test";
import assert from "node:assert/strict";
import { requireIdentity } from "../src/identity.js";

test("identity integration missing fails closed", async () => {
  await assert.rejects(
    () => requireIdentity(new Request("https://example.test/api/me"), {}),
    error => error.status === 503 && error.code === "AUTH_NOT_CONFIGURED"
  );
});

test("invalid identity provider response is rejected", async () => {
  const env = { IDENTITY: { fetch: async () => new Response(JSON.stringify({ email: "x@example.test" }), { status: 200 }) } };
  await assert.rejects(
    () => requireIdentity(new Request("https://example.test/api/me"), env),
    error => error.status === 401 && error.code === "INVALID_IDENTITY"
  );
});
