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

