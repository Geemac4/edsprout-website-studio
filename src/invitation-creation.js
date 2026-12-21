import { INVITABLE_ROLES, INVITATION_TTL_MS, generateInvitationToken, hashInvitationToken, normalizeInvitationEmail } from "./invitations.js";

function failure(status, code, message) {
  return Object.assign(new Error(message), { status, code });
}

/**
 * Create an invitation for an existing workspace.
 * Authorization is checked against active membership, never caller-supplied roles.
 * The raw token is returned only to trusted server code for immediate delivery.
 */
export async function issueInvitation(db, input) {
  const email = normalizeInvitationEmail(input?.email);
  if (!email || !INVITABLE_ROLES.includes(input?.role) ||
      typeof input?.tenantId !== "string" || !input.tenantId ||
      typeof input?.actorUserId !== "string" || !input.actorUserId) {
    throw failure(400, "INVALID_INVITATION_INPUT", "A valid email, workspace, inviter and permitted role are required.");
  }

  const authorization = await db.prepare(
    "SELECT m.role FROM memberships m JOIN tenants t ON t.id = m.tenant_id JOIN users u ON u.id = m.user_id WHERE m.tenant_id = ? AND m.user_id = ? AND m.role IN ('owner','admin') AND t.status = 'active' AND u.status = 'active'"
  ).bind(input.tenantId, input.actorUserId).first();

  if (!authorization) throw failure(404, "WORKSPACE_NOT_FOUND", "Workspace not found.");

  const now = input.now instanceof Date ? input.now : new Date();
  const nowIso = now.toISOString();
  const existing = await db.prepare(
    "SELECT id FROM membership_invitations WHERE tenant_id = ? AND email_normalized = ? AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at > ? LIMIT 1"
  ).bind(input.tenantId, email, nowIso).first();
  if (existing) throw failure(409, "INVITATION_ALREADY_PENDING", "An active invitation already exists for this email in this workspace.");

  const token = generateInvitationToken();
  const tokenHash = await hashInvitationToken(token);
  const id = crypto.randomUUID();
  const expiresAt = new Date(now.getTime() + INVITATION_TTL_MS).toISOString();

  const insert = db.prepare(
    "INSERT INTO membership_invitations (id, tenant_id, email_normalized, role, token_hash, invited_by, expires_at, created_at) SELECT ?, ?, ?, ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM memberships m JOIN tenants t ON t.id = m.tenant_id JOIN users u ON u.id = m.user_id WHERE m.tenant_id = ? AND m.user_id = ? AND m.role IN ('owner','admin') AND t.status = 'active' AND u.status = 'active') AND NOT EXISTS (SELECT 1 FROM membership_invitations i WHERE i.tenant_id = ? AND i.email_normalized = ? AND i.accepted_at IS NULL AND i.revoked_at IS NULL AND i.expires_at > ?)"
  ).bind(id, input.tenantId, email, input.role, tokenHash, input.actorUserId, expiresAt, nowIso, input.tenantId, input.actorUserId, input.tenantId, email, nowIso);

  const audit = db.prepare(
    "INSERT INTO audit_events (id, tenant_id, actor_user_id, action, resource_type, resource_id, metadata_json) SELECT ?, ?, ?, 'membership.invitation.created', 'membership_invitation', ?, ? WHERE EXISTS (SELECT 1 FROM membership_invitations i WHERE i.id = ? AND i.token_hash = ?)"
  ).bind(crypto.randomUUID(), input.tenantId, input.actorUserId, id, JSON.stringify({ email, role: input.role, expiresAt }), id, tokenHash);

  const results = await db.batch([insert, audit]);
  if (results.some(result => !result.success) || results[0]?.meta?.changes !== 1 || results[1]?.meta?.changes !== 1) {
    throw failure(409, "INVITATION_CREATION_CONFLICT", "The invitation could not be created. Check whether another invitation was created and try again.");
  }

  return { id, token, email, role: input.role, expiresAt, workspaceId: input.tenantId };
}
