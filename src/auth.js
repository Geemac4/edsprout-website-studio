import { betterAuth } from "better-auth";

// Create the auth instance per Worker request because Cloudflare bindings are
// request-scoped. Auth endpoints stay unavailable until all required settings
// are configured, and the protected API continues to fail closed.
export function createAuth(env) {
  const baseURLValue = typeof env?.APP_BASE_URL === "string" ? env.APP_BASE_URL.replace(/\/$/, "") : "";
  const secureOrigin = baseURLValue.startsWith("https://");
  const localOrigin = /^http:\/\/(localhost|127\.0\.0\.1)(:\\d+)?$/.test(baseURLValue);
  if (!env?.DB || typeof env.DB.prepare !== "function" ||
      typeof env.BETTER_AUTH_SECRET !== "string" || env.BETTER_AUTH_SECRET.length < 32 ||
      (!secureOrigin && !localOrigin)) {
    return null;
  }

  const baseURL = baseURLValue;

  return betterAuth({
    appName: "EdSprout Website Studio",
    baseURL,
    secret: env.BETTER_AUTH_SECRET,
    database: env.DB,
    trustedOrigins: [baseURL],
    emailAndPassword: {
      enabled: true,
      disableSignUp: true,
      minPasswordLength: 12,
      maxPasswordLength: 128
    },
    user: {
      modelName: "auth_users"
    },
    session: {
      modelName: "auth_sessions"
    },
    account: {
      modelName: "auth_accounts"
    },
    verification: {
      modelName: "auth_verifications"
    },
    advanced: {
      ipAddress: {
        ipAddressHeaders: ["cf-connecting-ip"]
      },
      useSecureCookies: secureOrigin
    }
  });
}
