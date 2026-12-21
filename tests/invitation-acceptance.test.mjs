import test from "node:test";
import assert from "node:assert/strict";
import { acceptInvitation } from "../src/invitation-acceptance.js";
import { hashInvitationToken } from "../src/invitations.js";

const token = "a".repeat(64);
const now = new Date("2026-12-21T12:00:00.000Z");
const identity = { userId: "user-1", email: "OWNER@example.com", emailVerified: true };
const activeInvitation = {
  id: "invite-1", tenant_id: "tenant-1", email_normalized: "owner@example.com",
  role: "editor", expires_at: "2026-12-28T12:00:00.000Z",
  accepted_at: null, revoked_at: null, tenant_status: "active"
};

function fakeDb({ invitation = activeInvitation, batchResults } = {}) {
  const calls = [];
  const db = {
    prepare(sql) {
      return {
        bind(...values) {
          const statement = {
            sql, values,
            first: async () => {
              calls.push({ type: "first", sql, values });
              if (sql.includes("FROM membership_invitations i JOIN tenants")) return invitation;
              if (sql.includes("SELECT role FROM memberships")) return { role: "editor" };
              return null;
            },
            run: async () => ({ success: true, meta: { changes: 1 } })
          };
          return statement;
        }
      };
    },
    async batch(statements) {
      calls.push({ type: "batch", statements });
      return batchResults ?? [
        { success: true, meta: { changes: 1 } },
        { success: true, meta: { changes: 1 } },
        { success: true, meta: { changes: 1 } }
      ];
    },
    calls
  };
  return db;
}

test("acceptance requires a verified identity email", async () => {
  const db = fakeDb();
  await assert.rejects(
    () => acceptInvitation(db, { token, identity: { ...identity, emailVerified: false }, now }),
    error => error.code === "VERIFIED_EMAIL_REQUIRED"
  );
  assert.equal(db.calls.length, 0);
});

test("acceptance rejects a different verified email", async () => {
  const db = fakeDb();
  await assert.rejects(
    () => acceptInvitation(db, { token, identity: { ...identity, email: "other@example.com" }, now }),
    error => error.code === "INVITATION_EMAIL_MISMATCH"
  );
  assert.equal(db.calls.some(call => call.type === "batch"), false);
});

test("acceptance rejects expired, revoked and already-used invitations", async () => {
  for (const [patch, code] of [
    [{ expires_at: "2026-12-20T12:00:00.000Z" }, "INVITATION_EXPIRED"],
    [{ revoked_at: "2026-12-20T12:00:00.000Z" }, "INVITATION_REVOKED"],
    [{ accepted_at: "2026-12-20T12:00:00.000Z" }, "INVITATION_ALREADY_USED"]
  ]) {
    const db = fakeDb({ invitation: { ...activeInvitation, ...patch } });
    await assert.rejects(() => acceptInvitation(db, { token, identity, now }), error => error.code === code);
    assert.equal(db.calls.some(call => call.type === "batch"), false);
  }
});

test("acceptance atomically inserts membership, consumes invitation and audits", async () => {
  const db = fakeDb();
  const result = await acceptInvitation(db, { token, identity, now });
  assert.deepEqual(result, { accepted: true, workspaceId: "tenant-1", role: "editor" });
  const batch = db.calls.find(call => call.type === "batch");
  assert.equal(batch.statements.length, 3);
  assert.match(batch.statements[0].sql, /INSERT INTO memberships/);
  assert.match(batch.statements[0].sql, /lower\(trim\(u.email\)\) = i.email_normalized/);
  assert.match(batch.statements[1].sql, /UPDATE membership_invitations SET accepted_by/);
  assert.match(batch.statements[2].sql, /membership\.invitation\.accepted/);
  assert.ok(batch.statements.every(statement => statement.values.every(value => value !== token)));
});

test("acceptance reports a race or failed atomic batch without claiming success", async () => {
  const db = fakeDb({ batchResults: [
    { success: true, meta: { changes: 1 } },
    { success: true, meta: { changes: 0 } },
    { success: true, meta: { changes: 0 } }
  ] });
  await assert.rejects(
    () => acceptInvitation(db, { token, identity, now }),
    error => error.code === "INVITATION_ACCEPTANCE_CONFLICT"
  );
});

test("only a hash of the raw invitation token is used in the database lookup", async () => {
  const db = fakeDb();
  await acceptInvitation(db, { token, identity, now });
  const lookup = db.calls.find(call => call.type === "first");
  assert.equal(lookup.values[0], await hashInvitationToken(token));
  assert.notEqual(lookup.values[0], token);
});
