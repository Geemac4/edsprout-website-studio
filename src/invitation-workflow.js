import { issueInvitation } from "./invitation-creation.js";
import { revokeInvitation } from "./invitation-revocation.js";
import { sendInvitationEmail } from "./invitation-email.js";

function deliveryFailure(revoked) {
  return Object.assign(
    new Error(revoked
      ? "The invitation email could not be sent. The pending invitation was safely revoked."
      : "The invitation email could not be sent and its invitation could not be safely revoked. Contact support."),
    { status: 502, code: "INVITATION_EMAIL_FAILED", invitationRevoked: revoked }
  );
}

/**
 * Trusted server-side orchestration. This is deliberately not an HTTP route.
 * If delivery fails, it attempts to revoke the newly created invitation so
 * an undelivered active token is not left pending.
 */
export async function inviteWorkspaceMember(db, env, input, services = {}) {
  const issue = services.issueInvitation ?? issueInvitation;
  const send = services.sendInvitationEmail ?? sendInvitationEmail;
  const revoke = services.revokeInvitation ?? revokeInvitation;

  const invitation = await issue(db, input);
  try {
    const delivery = await send(env, invitation, input.workspaceName);
    return {
      invitationId: invitation.id,
      email: invitation.email,
      role: invitation.role,
      expiresAt: invitation.expiresAt,
      delivery
    };
  } catch {
    let revoked = false;
    try {
      const result = await revoke(db, {
        tenantId: input.tenantId,
        invitationId: invitation.id,
        actorUserId: input.actorUserId,
        now: input.now
      });
      revoked = result?.revoked === true;
    } catch {
      // Do not mask the delivery failure or expose the raw invitation token.
    }
    throw deliveryFailure(revoked);
  }
}
