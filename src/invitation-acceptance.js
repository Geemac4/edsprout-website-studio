import { canAcceptInvitation, hashInvitationToken, normalizeInvitationEmail } from "./invitations.js";

function failure(status, code, message) {
  return Object.assign(new Error(message), { status, code });
}

/**
 * Consume an invitation for the currently authenticated, email-verified user.
 * D1 batch executes the membership insert, invitation consumption and audit
 * record together. The token is never returned or written to logs.
 */
export async function acceptInvitation(db, input) {
  if (!canAcceptInvitation(input?.identity) || typeof input.identity.userId !== "string" || !input.identity.userId) {
    throw failure(403, "VERIFIED_EMAIL_REQUIRED", "A verified account email is required to accept this invitation.");
  }

  let tokenHash;
  try {
    tokenHash = await hashInvitationToken(input.token);
  } catch {
    throw failure(400, "INVALID_INVITATION_TOKEN", "The invitation link is invalid.");
  }

  const email = normalizeInvitationEmail(input.identity.email);
  const now = input.now instanceof Date ? input.now : new Date();
  const nowIso = now.toISOString();

  const invitation = await db.prepare(
    "SELECT i.id, i.tenant_id, i.email_normalized, i.role, i.expires_at, i.accepted_at, i.revoked_at, t.status AS tenant_status FROM membership_invitations i JOIN tenants t ON t.id = i.tenant_id WHERE i.token_hash = ?"
  ).bind(tokenHash).first();

  if (!invitation) throw failure(404, "INVITATION_NOT_FOUND", "This invitation link is invalid.");
  if (invitation.email_normalized !== email) {
    throw failure(403, "INVITATION_EMAIL_MISMATCH", "Sign in with the verified email address that received this invitation.");
  }
  if (invitation.accepted_at) throw failure(409, "INVITATION_ALREADY_USED", "This invitation has already been used.");
  if (invitation.revoked_at) throw failure(410, "INVITATION_REVOKED", "This invitation is no longer active.");
  if (invitation.expires_at <= nowIso) throw failure(410, "INVITATION_EXPIRED", "This invitation has expired.");
  if (invitation.tenant_status !== "active") throw failure(410, "WORKSPACE_UNAVAILABLE", "This workspace is not currently available.");

  const membershipInsert = db.prepare(
    "INSERT INTO memberships (tenant_id, user_id, role) SELECT i.tenant_id, ?, i.role FROM membership_invitations i JOIN tenants t ON t.id = i.tenant_id JOIN users u ON u.id = ? WHERE i.id = ? AND i.token_hash = ? AND i.email_normalized = ? AND i.accepted_at IS NULL AND i.revoked_at IS NULL AND i.expires_at > ? AND t.status = 'active' AND u.status = 'active' AND lower(trim(u.email)) = i.email_normalized ON CONFLICT(tenant_id, user_id) DO NOTHING"
  ).bind(input.identity.userId, input.identity.userId, invitation.id, tokenHash, email, nowIso);

  const consumeInvitation = db.prepare(
    "UPDATE membership_invitations SET accepted_by = ?, accepted_at = ? WHERE id = ? AND token_hash = ? AND email_normalized = ? AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at > ? AND EXISTS (SELECT 1 FROM tenants t WHERE t.id = membership_invitations.tenant_id AND t.status = 'active') AND EXISTS (SELECT 1 FROM users u WHERE u.id = ? AND u.status = 'active' AND lower(trim(u.email)) = membership_invitations.email_normalized) AND EXISTS (SELECT 1 FROM memberships m WHERE m.tenant_id = membership_invitations.tenant_id AND m.user_id = ?)"
  ).bind(input.identity.userId, nowIso, invitation.id, tokenHash, email, nowIso, input.identity.userId, input.identity.userId);

  const auditEvent = db.prepare(
    "INSERT INTO audit_events (id, tenant_id, actor_user_id, action, resource_type, resource_id, metadata_json) SELECT ?, i.tenant_id, ?, 'membership.invitation.accepted', 'membership_invitation', i.id, ? FROM membership_invitations i WHERE i.id = ? AND i.accepted_by = ? AND i.accepted_at = ?"
  ).bind(crypto.randomUUID(), input.identity.userId, JSON.stringify({ role: invitation.role }), invitation.id, input.identity.userId, nowIso);

  const results = await db.batch([membershipInsert, consumeInvitation, auditEvent]);
  if (results.some(result => !result.success) || results[1]?.meta?.changes !== 1 || results[2]?.meta?.changes !== 1) {
    throw failure(409, "INVITATION_ACCEPTANCE_CONFLICT", "This invitation could not be accepted. It may have been used, revoked or expired. Request a new invitation if needed.");
  }

  const membership = await db.prepare(
    "SELECT role FROM memberships WHERE tenant_id = ? AND user_id = ?"
  ).bind(invitation.tenant_id, input.identity.userId).first();

  return {
    accepted: true,
    workspaceId: invitation.tenant_id,
    role: membership?.role ?? invitation.role
  };
}
