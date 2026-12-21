import test from "node:test";
import assert from "node:assert/strict";
import { issueInvitation } from "../src/invitation-creation.js";
import { hashInvitationToken } from "../src/invitations.js";

const input = {
  tenantId: "tenant-1", actorUserId: "owner-1",
  email: "  New.Member@Example.com ", role: "editor",
  now: new Date("2026-12-21T12:00:00.000Z")
};

function fakeDb({ authorization = { role: "owner" }, existing = null, batchResults } = {}) {
  const calls = [];
  return {
    calls,
    prepare(sql) {
      return {
        bind(...values) {
          return {
            sql, values,
            first: async () => {
              calls.push({ type: "first", sql, values });
              if (sql.includes("FROM memberships m JOIN tenants")) return authorization && ["owner", "admin"].includes(authorization.role) ? authorization : null;
              if (sql.includes("FROM membership_invitations WHERE tenant_id")) return existing;
              return null;
            }
          };
        }
      };
    },
    async batch(statements) {
      calls.push({ type: "batch", statements });
      return batchResults ?? [
        { success: true, meta: { changes: 1 } },
        { success: true, meta: { changes: 1 } }
      ];
    }
  };
}

test("owner can issue a normalized, time-limited invitation and audit it", async () => {
  const db = fakeDb();
  const result = await issueInvitation(db, input);
  assert.equal(result.email, "new.member@example.com");
  assert.equal(result.role, "editor");
  assert.equal(result.workspaceId, "tenant-1");
  assert.equal(result.expiresAt, "2026-12-28T12:00:00.000Z");
  assert.match(result.token, /^[a-f0-9]{64}$/);
  const batch = db.calls.find(call => call.type === "batch");
  assert.equal(batch.statements.length, 2);
  assert.match(batch.statements[0].sql, /INSERT INTO membership_invitations/);
  assert.match(batch.statements[0].sql, /m\.role IN \('owner','admin'\)/);
  assert.match(batch.statements[1].sql, /membership\.invitation\.created/);
  assert.equal(batch.statements[0].values[4], await hashInvitationToken(result.token));
  assert.ok(batch.statements.every(statement => statement.values.every(value => value !== result.token)));
});

test("non-admin and non-member cannot issue invitations", async () => {
  for (const authorization of [null, { role: "editor" }, { role: "viewer" }]) {
    const db = fakeDb({ authorization });
    await assert.rejects(() => issueInvitation(db, input), error => error.code === "WORKSPACE_NOT_FOUND");
    assert.equal(db.calls.some(call => call.type === "batch"), false);
  }
});

test("duplicate pending invitation is rejected", async () => {
  const db = fakeDb({ existing: { id: "existing-invite" } });
  await assert.rejects(() => issueInvitation(db, input), error => error.code === "INVITATION_ALREADY_PENDING");
  assert.equal(db.calls.some(call => call.type === "batch"), false);
});

test("owner role and malformed invitation inputs are rejected", async () => {
  const db = fakeDb();
  await assert.rejects(() => issueInvitation(db, { ...input, role: "owner" }), error => error.code === "INVALID_INVITATION_INPUT");
  await assert.rejects(() => issueInvitation(db, { ...input, email: "not-an-email" }), error => error.code === "INVALID_INVITATION_INPUT");
  assert.equal(db.calls.length, 0);
});

test("failed conditional insert never claims invitation creation", async () => {
  const db = fakeDb({ batchResults: [
    { success: true, meta: { changes: 0 } },
    { success: true, meta: { changes: 0 } }
  ] });
  await assert.rejects(() => issueInvitation(db, input), error => error.code === "INVITATION_CREATION_CONFLICT");
});
