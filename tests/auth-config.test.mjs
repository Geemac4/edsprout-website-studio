import test from "node:test";
import assert from "node:assert/strict";
import { createAuth } from "../src/auth.js";

test("authentication stays disabled without its database, secret and base URL", () => {
  assert.equal(createAuth({}), null);
  assert.equal(createAuth({
    DB: { prepare() {} },
    APP_BASE_URL: "https://studio.example"
  }), null);
  assert.equal(createAuth({
    DB: { prepare() {} },
    BETTER_AUTH_SECRET: "short",
    APP_BASE_URL: "https://studio.example"
  }), null);
});

test("authentication rejects insecure non-local application origins", () => {
  assert.equal(createAuth({
    DB: { prepare() {} },
    BETTER_AUTH_SECRET: "x".repeat(40),
    APP_BASE_URL: "http://studio.example"
  }), null);
});

test("creates a D1-backed auth handler only with a complete secure configuration", () => {
  const auth = createAuth({
    DB: { prepare() {}, batch() {} },
    BETTER_AUTH_SECRET: "s".repeat(48),
    APP_BASE_URL: "https://studio.edsprout.example"
  });
  assert.equal(typeof auth.handler, "function");
  assert.equal(typeof auth.api.getSession, "function");
  assert.equal(auth.options.emailAndPassword.disableSignUp, true);
  assert.equal(auth.options.emailAndPassword.minPasswordLength, 12);
});
