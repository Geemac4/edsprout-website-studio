// Adapter contract: bind IDENTITY to a trusted identity-provider integration.
// It must validate signature, issuer, audience, expiry and revocation server-side.
// Never trust identity claims supplied in request headers or JSON.
export async function requireIdentity(request, env) {
  if (!env.IDENTITY || typeof env.IDENTITY.fetch !== "function") {
    const error = new Error("Authentication is not configured yet.");
    error.status = 503;
    error.code = "AUTH_NOT_CONFIGURED";
    throw error;
  }
  const response = await env.IDENTITY.fetch(new Request("https://identity.internal/verify", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ authorization: request.headers.get("authorization"), cookie: request.headers.get("cookie") })
  }));
  if (!response.ok) {
    const error = new Error("Authentication is required.");
    error.status = 401;
    error.code = "UNAUTHENTICATED";
    throw error;
  }
  const data = await response.json();
  if (typeof data?.userId !== "string" || !data.userId) {
    const error = new Error("Identity provider returned an invalid identity.");
    error.status = 401;
    error.code = "INVALID_IDENTITY";
    throw error;
  }
  return { userId: data.userId, email: typeof data.email === "string" ? data.email : null };
}
