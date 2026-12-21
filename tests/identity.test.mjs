import test from "node:test";
import assert from "node:assert/strict";
import { requireIdentity } from "../src/identity.js";

function makeEnv(identityData, account = { id: "eds-user-1", email: "person@example.test" }, status = 200) {
  return {
    IDENTITY: {
      fetch: async () => new Response(
        identityData === null ? "not-json" : JSON.stringify(identityData),
        { status }
      )
    },
    DB: {
      prepare(sql) {
        assert.match(sql, /identity_subject = \?/);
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

test("missing identity integration fails closed", async () => {
  await assert.rejects(
    () => requireIdentity(new Request("https://example.test/api/me"), {}),
    error => error.status === 503 && error.code === "AUTH_NOT_CONFIGURED"
  );
});

test("missing EdSprout account directory fails closed", async () => {
  const env = { IDENTITY: { fetch: async () => new Response("{}") } };
  await assert.rejects(
    () => requireIdentity(new Request("https://example.test/api/me"), env),
    error => error.status === 503 && error.code === "IDENTITY_STORE_NOT_CONFIGURED"
  );
});

test("rejects invalid identity-provider response", async () => {
  const env = makeEnv({ email: "person@example.test" });
  await assert.rejects(
    () => requireIdentity(new Request("https://example.test/api/me"), env),
    error => error.status === 401 && error.code === "INVALID_IDENTITY"
  );
});

test("requires verified email", async () => {
  const env = makeEnv({ userId: "auth-subject-1", email: "person@example.test", emailVerified: false });
  await assert.rejects(
    () => requireIdentity(new Request("https://example.test/api/me"), env),
    error => error.status === 403 && error.code === "EMAIL_NOT_VERIFIED"
  );
});

test("rejects verified identities not provisioned by EdSprout", async () => {
  const env = makeEnv(
    { userId: "auth-subject-1", email: "person@example.test", emailVerified: true },
    null
  );
  await assert.rejects(
    () => requireIdentity(new Request("https://example.test/api/me"), env),
    error => error.status === 403 && error.code === "ACCOUNT_NOT_PROVISIONED"
  );
});

test("maps verified auth subject to the internal EdSprout user ID", async () => {
  const env = makeEnv({
    userId: "auth-subject-1",
    email: " PERSON@EXAMPLE.TEST ",
    emailVerified: true
  });
  assert.deepEqual(
    await requireIdentity(new Request("https://example.test/api/me"), env),
    { userId: "eds-user-1", email: "person@example.test", emailVerified: true }
  );
});

test("rejects inactive or email-mismatched accounts returned as absent", async () => {
  const env = makeEnv(
    { userId: "auth-subject-1", email: "person@example.test", emailVerified: true },
    null
  );
  await assert.rejects(
    () => requireIdentity(new Request("https://example.test/api/me"), env),
    error => error.status === 403 && error.code === "ACCOUNT_NOT_PROVISIONED"
  );
});
