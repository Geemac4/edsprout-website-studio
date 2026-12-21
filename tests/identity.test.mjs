import test from "node:test";
import assert from "node:assert/strict";
import { requireIdentity } from "../src/identity.js";

function makeAuth(user, shouldThrow = false) {
  return {
    api: {
      async getSession({ headers }) {
        assert.equal(headers.get("cookie"), "session=private");
        if (shouldThrow) throw new Error("provider detail must not escape");
        return user ? { user } : null;
      }
    }
  };
}

function makeEnv(account = { id: "eds-user-1", email: "person@example.test" }) {
  return {
    DB: {
      prepare(sql) {
        assert.match(sql, /identity_subject = \?/);
        assert.match(sql, /status = 'active'/);
        return {
          bind(subject, email) {
            assert.equal(subject, "auth-subject-1");
            assert.equal(email, "person@example.test");
            return { first: async () => account };
          }
        };
      }
    }
  };
}

const request = () => new Request("https://example.test/api/me", {
  headers: { cookie: "session=private" }
});

test("missing Better Auth instance fails closed", async () => {
  await assert.rejects(
    () => requireIdentity(request(), makeEnv(), null),
    error => error.status === 503 && error.code === "AUTH_NOT_CONFIGURED"
  );
});

test("missing EdSprout account directory fails closed", async () => {
  await assert.rejects(
    () => requireIdentity(request(), {}, makeAuth({
      id: "auth-subject-1", email: "person@example.test", emailVerified: true
    })),
    error => error.status === 503 && error.code === "IDENTITY_STORE_NOT_CONFIGURED"
  );
});

test("session validation errors become a safe authentication failure", async () => {
  await assert.rejects(
    () => requireIdentity(request(), makeEnv(), makeAuth(null, true)),
    error => error.status === 503 && error.code === "AUTH_SESSION_UNAVAILABLE" &&
      !error.message.includes("provider detail")
  );
});

test("missing or malformed session is unauthenticated", async () => {
  await assert.rejects(
    () => requireIdentity(request(), makeEnv(), makeAuth(null)),
    error => error.status === 401 && error.code === "UNAUTHENTICATED"
  );
  await assert.rejects(
    () => requireIdentity(request(), makeEnv(), makeAuth({ id: "", email: "person@example.test" })),
    error => error.status === 401 && error.code === "UNAUTHENTICATED"
  );
});

test("requires verified email from the server-validated session", async () => {
  await assert.rejects(
    () => requireIdentity(request(), makeEnv(), makeAuth({
      id: "auth-subject-1", email: "person@example.test", emailVerified: false
    })),
    error => error.status === 403 && error.code === "EMAIL_NOT_VERIFIED"
  );
});

test("account-directory failures are reported as service unavailable", async () => {
  const env = { DB: { prepare() { throw new Error("database details must not escape"); } } };
  await assert.rejects(
    () => requireIdentity(request(), env, makeAuth({
      id: "auth-subject-1", email: "person@example.test", emailVerified: true
    })),
    error => error.status === 503 && error.code === "IDENTITY_STORE_UNAVAILABLE" &&
      !error.message.includes("database details")
  );
});

test("rejects verified identities not provisioned by EdSprout", async () => {
  await assert.rejects(
    () => requireIdentity(request(), makeEnv(null), makeAuth({
      id: "auth-subject-1", email: "person@example.test", emailVerified: true
    })),
    error => error.status === 403 && error.code === "ACCOUNT_NOT_PROVISIONED"
  );
});

test("maps Better Auth subject to the internal EdSprout user ID", async () => {
  assert.deepEqual(
    await requireIdentity(request(), makeEnv(), makeAuth({
      id: "auth-subject-1",
      email: " PERSON@EXAMPLE.TEST ",
      emailVerified: true
    })),
    { userId: "eds-user-1", email: "person@example.test", emailVerified: true }
  );
});

test("rejects inactive or email-mismatched accounts returned as absent", async () => {
  await assert.rejects(
    () => requireIdentity(request(), makeEnv(null), makeAuth({
      id: "auth-subject-1", email: "person@example.test", emailVerified: true
    })),
    error => error.status === 403 && error.code === "ACCOUNT_NOT_PROVISIONED"
  );
});
