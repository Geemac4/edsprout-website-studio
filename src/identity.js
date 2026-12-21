// Resolve a trusted authentication subject to an EdSprout-managed user.
// IDENTITY must validate the session server-side. The browser never supplies
// identity claims directly. EdSprout's users table remains the authorization key.
function fail(status, code, message) {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  return error;
}

function normalizeEmail(value) {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

export async function requireIdentity(request, env) {
  if (!env.IDENTITY || typeof env.IDENTITY.fetch !== "function") {
    throw fail(503, "AUTH_NOT_CONFIGURED", "Authentication is not configured yet.");
  }
  if (!env.DB || typeof env.DB.prepare !== "function") {
    throw fail(503, "IDENTITY_STORE_NOT_CONFIGURED", "The account directory is not configured yet.");
  }

  const response = await env.IDENTITY.fetch(new Request("https://identity.internal/verify", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      authorization: request.headers.get("authorization"),
      cookie: request.headers.get("cookie")
    })
  }));

  if (!response.ok) {
    throw fail(401, "UNAUTHENTICATED", "Authentication is required.");
  }

  let data;
  try {
    data = await response.json();
  } catch {
    throw fail(401, "INVALID_IDENTITY", "Identity provider returned an invalid response.");
  }

  // userId is the stable subject from the identity provider, not the EdSprout
  // users.id primary key used by memberships, audit records and tenant APIs.
  if (typeof data?.userId !== "string" || !data.userId.trim() ||
      typeof data.email !== "string" || !normalizeEmail(data.email)) {
    throw fail(401, "INVALID_IDENTITY", "Identity provider returned an invalid identity.");
  }
  if (data.emailVerified !== true) {
    throw fail(403, "EMAIL_NOT_VERIFIED", "A verified email address is required.");
  }

  const account = await env.DB.prepare(
    "SELECT id, email FROM users WHERE identity_subject = ? AND status = 'active' AND lower(trim(email)) = ?"
  ).bind(data.userId, normalizeEmail(data.email)).first();

  if (!account) {
    throw fail(403, "ACCOUNT_NOT_PROVISIONED", "This verified account has not been provisioned by EdSprout.");
  }

  return {
    userId: account.id,
    email: account.email,
    emailVerified: true
  };
}
