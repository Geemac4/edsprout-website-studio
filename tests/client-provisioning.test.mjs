import test from "node:test";
import assert from "node:assert/strict";
import { provisionClientWorkspace, validateClientProvisioningInput } from "../src/client-provisioning.js";

const validInput = {
  displayName: "Demo Client",
  email: "owner@example.test",
  workspaceName: "Demo Workspace",
  workspaceSlug: "demo-workspace",
  websiteName: "Demo Website",
  websiteSlug: "demo-site"
};

function fixture({ existingAppUser = null, existingAuthUser = null, batchFails = false } = {}) {
  const calls = { created: 0, verification: 0, batches: 0, statements: [], createUserHeaders: null };
  let authRecord = existingAuthUser;
  const db = {
    prepare(sql) {
      return {
        bind(...values) {
          return {
            first: async () => {
              if (sql.includes("FROM users WHERE lower(trim(email))")) return existingAppUser;
              if (sql.includes("FROM tenants WHERE slug")) return null;
              if (sql.includes("FROM auth_users")) return authRecord;
              return null;
            }
          };
        }
      };
    },
    batch: async statements => {
      calls.batches += 1;
      calls.statements = statements;
      if (batchFails && calls.batches === 1) throw new Error("simulated D1 failure");
      return statements.map(() => ({ success: true, meta: { changes: 1 } }));
    }
  };
  const auth = {
    api: {
      createUser: async ({ body, headers }) => {
        calls.created += 1;
        calls.createUserHeaders = headers;
        assert.equal(body.email, validInput.email);
        assert.equal(body.role, "user");
        assert.ok(body.password.length >= 32);
        authRecord = { id: "auth-user-1", email: body.email, name: body.name };
        return { user: authRecord };
      },
      sendVerificationEmail: async ({ body }) => {
        calls.verification += 1;
        assert.equal(body.email, validInput.email);
        assert.equal(body.callbackURL, "https://studio.example/?verified=1");
      }
    }
  };
  return { db, auth, calls };
}

test("client provisioning validates required identity and workspace fields", () => {
  assert.deepEqual(validateClientProvisioningInput(validInput).value.email, "owner@example.test");
  assert.ok(validateClientProvisioningInput({ ...validInput, workspaceSlug: "../bad" }).error);
  assert.ok(validateClientProvisioningInput({ ...validInput, email: "not-an-email" }).error);
});

test("provisions an auth identity, EdSprout owner, workspace and draft website", async () => {
  const f = fixture();
  const operatorHeaders = new Headers({ cookie: "better-auth.session_token=verified-session" });
  const result = await provisionClientWorkspace(f.db, f.auth, validInput, "operator-1", "https://studio.example", operatorHeaders);
  assert.equal(result.status, 201);
  assert.equal(result.body.created, true);
  assert.equal(result.body.verificationRequested, true);
  assert.equal(result.body.client.email, validInput.email);
  assert.equal(result.body.website.status, "draft");
  assert.equal(f.calls.created, 1);
  assert.equal(f.calls.createUserHeaders, operatorHeaders);
  assert.equal(f.calls.verification, 1);
  assert.equal(f.calls.statements.length, 5);
});

test("does not create a second EdSprout identity for an existing client email", async () => {
  const f = fixture({ existingAppUser: { id: "user-existing" } });
  const result = await provisionClientWorkspace(f.db, f.auth, validInput, "operator-1", "https://studio.example");
  assert.equal(result.status, 409);
  assert.equal(result.body.error, "CLIENT_ALREADY_PROVISIONED");
  assert.equal(f.calls.created, 0);
  assert.equal(f.calls.batches, 0);
});

test("retry reuses a Better Auth identity created before a D1 failure", async () => {
  const f = fixture({ batchFails: true });
  const first = await provisionClientWorkspace(f.db, f.auth, validInput, "operator-1", "https://studio.example");
  assert.equal(first.status, 503);
  assert.equal(first.body.error, "CLIENT_RECORDS_PENDING");
  assert.equal(f.calls.created, 1);
  assert.equal(f.calls.batches, 1);

  const retry = await provisionClientWorkspace(f.db, f.auth, validInput, "operator-1", "https://studio.example");
  assert.equal(retry.status, 201);
  assert.equal(f.calls.created, 1);
  assert.equal(f.calls.batches, 2);
});
