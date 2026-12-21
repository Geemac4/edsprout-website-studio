// Resolve a Better Auth session to an EdSprout-managed application user.
// The auth session proves identity; the users table and memberships decide access.
function fail(status, code, message) {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  return error;
}

function normalizeEmail(value) {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

export async function requireIdentity(request, env, auth) {
  if (!auth || !auth.api || typeof auth.api.getSession !== "function") {
    throw fail(503, "AUTH_NOT_CONFIGURED", "Authentication is not configured yet.");
  }
  if (!env.DB || typeof env.DB.prepare !== "function") {
    throw fail(503, "IDENTITY_STORE_NOT_CONFIGURED", "The account directory is not configured yet.");
  }

  let session;
  try {
    session = await auth.api.getSession({ headers: request.headers });
  } catch {
    throw fail(503, "AUTH_SESSION_UNAVAILABLE", "The authentication session service is temporarily unavailable.");
  }

  const authUser = session?.user;
  if (typeof authUser?.id !== "string" || !authUser.id.trim() ||
      typeof authUser.email !== "string" || !normalizeEmail(authUser.email)) {
    throw fail(401, "UNAUTHENTICATED", "Authentication is required.");
  }
  if (authUser.emailVerified !== true) {
    throw fail(403, "EMAIL_NOT_VERIFIED", "A verified email address is required.");
  }

  // Better Auth owns the login identity. EdSprout's users table remains the
  // application principal used by tenant memberships and audit records.
  let account;
  try {
    account = await env.DB.prepare(
      "SELECT id, email FROM users WHERE identity_subject = ? AND status = 'active' AND lower(trim(email)) = ?"
    ).bind(authUser.id, normalizeEmail(authUser.email)).first();
  } catch {
    throw fail(503, "IDENTITY_STORE_UNAVAILABLE", "The EdSprout account directory is temporarily unavailable.");
  }

  if (!account) {
    throw fail(403, "ACCOUNT_NOT_PROVISIONED", "This verified account has not been provisioned by EdSprout.");
  }

  return {
    userId: account.id,
    email: account.email,
    emailVerified: true
  };
}
