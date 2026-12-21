import test from "node:test";
import assert from "node:assert/strict";
import { inviteWorkspaceMember } from "../src/invitation-workflow.js";

const input = {
  tenantId: "tenant-1", actorUserId: "owner-1",
  workspaceName: "Client Workspace", email: "client@example.com",
  role: "editor"
};
const invitation = {
  id: "invite-1", token: "a".repeat(64),
  email: "client@example.com", role: "editor",
  expiresAt: "2026-12-28T12:00:00.000Z"
};

test("successful workflow returns safe invitation details and delivery reference", async () => {
  const result = await inviteWorkspaceMember({}, {}, input, {
    issueInvitation: async () => invitation,
    sendInvitationEmail: async () => ({ provider: "resend", messageId: "message-1" })
  });
  assert.deepEqual(result, {
    invitationId: "invite-1",
    email: "client@example.com",
    role: "editor",
    expiresAt: invitation.expiresAt,
    delivery: { provider: "resend", messageId: "message-1" }
  });
  assert.equal(JSON.stringify(result).includes(invitation.token), false);
});

test("failed email delivery attempts to revoke the invitation", async () => {
  let revokeInput;
  await assert.rejects(
    () => inviteWorkspaceMember({}, {}, input, {
      issueInvitation: async () => invitation,
      sendInvitationEmail: async () => { throw new Error("provider failure"); },
      revokeInvitation: async (_db, args) => {
        revokeInput = args;
        return { revoked: true };
      }
    }),
    error => error.code === "INVITATION_EMAIL_FAILED" && error.invitationRevoked === true
  );
  assert.deepEqual(revokeInput, {
    tenantId: "tenant-1",
    invitationId: "invite-1",
    actorUserId: "owner-1",
    now: undefined
  });
});

test("failed email delivery reports when compensating revocation also fails", async () => {
  await assert.rejects(
    () => inviteWorkspaceMember({}, {}, input, {
      issueInvitation: async () => invitation,
      sendInvitationEmail: async () => { throw new Error("provider failure"); },
      revokeInvitation: async () => { throw new Error("database failure"); }
    }),
    error => error.code === "INVITATION_EMAIL_FAILED" && error.invitationRevoked === false
  );
});

test("does not attempt email if invitation creation fails", async () => {
  let sent = false;
  await assert.rejects(
    () => inviteWorkspaceMember({}, {}, input, {
      issueInvitation: async () => { throw new Error("not authorized"); },
      sendInvitationEmail: async () => { sent = true; }
    }),
    /not authorized/
  );
  assert.equal(sent, false);
});
