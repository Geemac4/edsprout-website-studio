import test from "node:test";
import assert from "node:assert/strict";
import { revokeInvitation } from "../src/invitation-revocation.js";

const now = new Date("2026-12-21T12:00:00.000Z");
const input = { tenantId: "tenant-1", invitationId: "invite-1", actorUserId: "admin-1", now };
const pending = { id: "invite-1", tenant_id: "tenant-1", accepted_at: null, revoked_at: null, role: "admin" };

function fakeDb({ invitation = pending, batchResults } = {}) {
  const calls = [];
  return {
    calls,
    prepare(sql) {
      return {
        bind(...values) {
          return {
            sql, values,
            first: async () => { calls.push({ type: "first", sql, values }); return invitation; }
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

test("workspace admin can revoke a pending invitation with an audit event", async () => {
  const db = fakeDb();
  const result = await revokeInvitation(db, input);
  assert.deepEqual(result, { revoked: true, invitationId: "invite-1", workspaceId: "tenant-1" });
  const batch = db.calls.find(call => call.type === "batch");
  assert.equal(batch.statements.length, 2);
  assert.match(batch.statements[0].sql, /UPDATE membership_invitations SET revoked_at/);
  assert.match(batch.statements[0].sql, /m\.role IN \('owner','admin'\)/);
  assert.match(batch.statements[1].sql, /membership\.invitation\.revoked/);
});

test("unauthorized or out-of-workspace invitation is not disclosed", async () => {
  const db = fakeDb({ invitation: null });
  await assert.rejects(() => revokeInvitation(db, input), error => error.code === "INVITATION_NOT_FOUND" && error.status === 404);
  assert.equal(db.calls.some(call => call.type === "batch"), false);
});

test("accepted or already revoked invitations cannot be revoked", async () => {
  for (const [patch, code] of [
    [{ accepted_at: "2026-12-21T11:00:00.000Z" }, "INVITATION_ALREADY_USED"],
    [{ revoked_at: "2026-12-21T11:00:00.000Z" }, "INVITATION_ALREADY_REVOKED"]
  ]) {
    const db = fakeDb({ invitation: { ...pending, ...patch } });
    await assert.rejects(() => revokeInvitation(db, input), error => error.code === code);
    assert.equal(db.calls.some(call => call.type === "batch"), false);
  }
});

test("revocation race does not claim success", async () => {
  const db = fakeDb({ batchResults: [
    { success: true, meta: { changes: 0 } },
    { success: true, meta: { changes: 0 } }
  ] });
  await assert.rejects(() => revokeInvitation(db, input), error => error.code === "INVITATION_REVOCATION_CONFLICT");
});
