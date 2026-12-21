function failure(status, code, message) {
  return Object.assign(new Error(message), { status, code });
}

/**
 * Revoke a pending invitation. Only an active workspace owner or admin may
 * revoke invitations for that workspace.
 */
export async function revokeInvitation(db, input) {
  if (!input?.tenantId || !input?.invitationId || !input?.actorUserId) {
    throw failure(400, "INVALID_INPUT", "Workspace, invitation and actor identifiers are required.");
  }

  const now = input.now instanceof Date ? input.now : new Date();
  const nowIso = now.toISOString();
  const invitation = await db.prepare(
    "SELECT i.id, i.tenant_id, i.accepted_at, i.revoked_at, m.role FROM membership_invitations i JOIN tenants t ON t.id = i.tenant_id JOIN memberships m ON m.tenant_id = t.id JOIN users u ON u.id = m.user_id WHERE i.id = ? AND i.tenant_id = ? AND m.user_id = ? AND m.role IN ('owner','admin') AND t.status = 'active' AND u.status = 'active'"
  ).bind(input.invitationId, input.tenantId, input.actorUserId).first();

  // Do not reveal whether an invitation exists to users without admin access.
  if (!invitation) throw failure(404, "INVITATION_NOT_FOUND", "Invitation not found.");
  if (invitation.accepted_at) throw failure(409, "INVITATION_ALREADY_USED", "An accepted invitation cannot be revoked.");
  if (invitation.revoked_at) throw failure(409, "INVITATION_ALREADY_REVOKED", "This invitation has already been revoked.");

  const update = db.prepare(
    "UPDATE membership_invitations SET revoked_at = ? WHERE id = ? AND tenant_id = ? AND accepted_at IS NULL AND revoked_at IS NULL AND EXISTS (SELECT 1 FROM memberships m JOIN tenants t ON t.id = m.tenant_id JOIN users u ON u.id = m.user_id WHERE m.tenant_id = membership_invitations.tenant_id AND m.user_id = ? AND m.role IN ('owner','admin') AND t.status = 'active' AND u.status = 'active')"
  ).bind(nowIso, input.invitationId, input.tenantId, input.actorUserId);

  const audit = db.prepare(
    "INSERT INTO audit_events (id, tenant_id, actor_user_id, action, resource_type, resource_id, metadata_json) SELECT ?, i.tenant_id, ?, 'membership.invitation.revoked', 'membership_invitation', i.id, '{}' FROM membership_invitations i WHERE i.id = ? AND i.tenant_id = ? AND i.revoked_at = ?"
  ).bind(crypto.randomUUID(), input.actorUserId, input.invitationId, input.tenantId, nowIso);

  const results = await db.batch([update, audit]);
  if (results.some(result => !result.success) || results[0]?.meta?.changes !== 1 || results[1]?.meta?.changes !== 1) {
    throw failure(409, "INVITATION_REVOCATION_CONFLICT", "This invitation could not be revoked. It may already have been accepted or revoked.");
  }
  return { revoked: true, invitationId: input.invitationId, workspaceId: input.tenantId };
}
