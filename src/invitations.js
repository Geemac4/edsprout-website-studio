export const INVITABLE_ROLES = Object.freeze(["admin", "editor", "viewer"]);
export const INVITATION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export function normalizeInvitationEmail(value) {
  if (typeof value !== "string") return null;
  const email = value.trim().toLowerCase();
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return null;
  return email;
}

export function canAcceptInvitation(identity) {
  return Boolean(identity && identity.emailVerified === true && normalizeInvitationEmail(identity.email));
}

export function generateInvitationToken() {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
}

export async function hashInvitationToken(token) {
  if (typeof token !== "string" || !/^[a-f0-9]{64}$/.test(token)) throw new TypeError("Invalid invitation token.");
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}

export async function createInvitationRecord(db, input) {
  const email = normalizeInvitationEmail(input?.email);
  if (!email) throw new TypeError("A valid invitation email is required.");
  if (!INVITABLE_ROLES.includes(input?.role)) throw new TypeError("The requested invitation role is not allowed.");
  if (typeof input?.tenantId !== "string" || !input.tenantId || typeof input?.invitedBy !== "string" || !input.invitedBy) {
    throw new TypeError("Workspace and inviter identifiers are required.");
  }
  const token = generateInvitationToken();
  const tokenHash = await hashInvitationToken(token);
  const now = input.now instanceof Date ? input.now : new Date();
  const expiresAt = new Date(now.getTime() + INVITATION_TTL_MS).toISOString();
  const id = crypto.randomUUID();
  await db.prepare(
    "INSERT INTO membership_invitations (id, tenant_id, email_normalized, role, token_hash, invited_by, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)"
  ).bind(id, input.tenantId, email, input.role, tokenHash, input.invitedBy, expiresAt, now.toISOString()).run();
  // Raw token is returned only to trusted server code for immediate email delivery.
  // Never persist, log or return it from a public API response.
  return { id, token, email, role: input.role, expiresAt };
}
