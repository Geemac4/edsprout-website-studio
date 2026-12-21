import test from "node:test";
import assert from "node:assert/strict";
import {
  INVITABLE_ROLES, INVITATION_TTL_MS, canAcceptInvitation,
  createInvitationRecord, generateInvitationToken, hashInvitationToken,
  normalizeInvitationEmail
} from "../src/invitations.js";

test("invitation email normalization is strict and consistent", () => {
  assert.equal(normalizeInvitationEmail(" Owner@Example.COM "), "owner@example.com");
  assert.equal(normalizeInvitationEmail("not-an-email"), null);
  assert.equal(normalizeInvitationEmail(""), null);
  assert.equal(normalizeInvitationEmail("x".repeat(255) + "@example.com"), null);
});

test("only verified identities with valid email can accept invitations", () => {
  assert.equal(canAcceptInvitation({ email: "OWNER@example.com", emailVerified: true }), true);
  assert.equal(canAcceptInvitation({ email: "owner@example.com", emailVerified: false }), false);
  assert.equal(canAcceptInvitation({ email: "owner@example.com" }), false);
  assert.equal(canAcceptInvitation({ email: null, emailVerified: true }), false);
});

test("invitation tokens are cryptographically random and hashed", async () => {
  const token = generateInvitationToken();
  assert.match(token, /^[a-f0-9]{64}$/);
  assert.notEqual(token, generateInvitationToken());
  const hash = await hashInvitationToken(token);
  assert.match(hash, /^[a-f0-9]{64}$/);
  assert.notEqual(hash, token);
  await assert.rejects(() => hashInvitationToken("short"), TypeError);
});

test("invitation record stores normalized email and token hash only", async () => {
  let sql = "";
  let values = [];
  const db = { prepare(statement) { sql = statement; return { bind(...args) { values = args; return { run: async () => ({ success: true }) }; } }; } };
  const now = new Date("2026-12-21T12:00:00.000Z");
  const record = await createInvitationRecord(db, { tenantId: "tenant-1", email: "OWNER@Example.com", role: "editor", invitedBy: "operator-1", now });
  assert.match(sql, /INSERT INTO membership_invitations/);
  assert.equal(values[2], "owner@example.com");
  assert.equal(values[3], "editor");
  assert.equal(values[4], await hashInvitationToken(record.token));
  assert.notEqual(values[4], record.token);
  assert.equal(record.expiresAt, new Date(now.getTime() + INVITATION_TTL_MS).toISOString());
  assert.ok(INVITABLE_ROLES.includes(record.role));
});

test("workspace owner role cannot be assigned through an invitation", async () => {
  const db = { prepare() { throw new Error("database should not be called"); } };
  await assert.rejects(() => createInvitationRecord(db, { tenantId: "tenant-1", email: "owner@example.com", role: "owner", invitedBy: "operator-1" }), /role is not allowed/);
});
