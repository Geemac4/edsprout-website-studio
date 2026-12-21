import { betterAuth } from "better-auth";
import { admin } from "better-auth/plugins";
import { sendAuthEmail, buildAuthEmail } from "./auth-email.js";
import { authAdminAccess, platformAdminRole, standardAuthRole } from "./auth-permissions.js";

// Create the auth instance per Worker request because Cloudflare bindings are
// request-scoped. Auth endpoints stay unavailable until all required settings
// are configured, and the protected API continues to fail closed.
export function createAuth(env, ctx) {
  const baseURLValue = typeof env?.APP_BASE_URL === "string" ? env.APP_BASE_URL.replace(/\/$/, "") : "";
  const secureOrigin = baseURLValue.startsWith("https://");
  const localOrigin = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(baseURLValue);
  if (!env?.DB || typeof env.DB.prepare !== "function" ||
      typeof env.BETTER_AUTH_SECRET !== "string" || env.BETTER_AUTH_SECRET.length < 32 ||
      (!secureOrigin && !localOrigin)) {
    return null;
  }

  const baseURL = baseURLValue;

  const deliverAuthEmail = async (user, actionUrl, purpose) => {
    let parsedUrl;
    try {
      parsedUrl = new URL(actionUrl);
    } catch {
      throw new Error("Authentication email link is invalid.");
    }
    if (parsedUrl.origin !== new URL(baseURL).origin) {
      throw new Error("Authentication email link origin is not trusted.");
    }
    const message = buildAuthEmail({
      recipientName: user?.name,
      actionUrl: parsedUrl.toString(),
      purpose
    });
    const task = sendAuthEmail(env, {
      to: user.email,
      ...message
    }).catch(() => {
      console.error("EdSprout authentication email delivery failed.");
    });
    if (ctx && typeof ctx.waitUntil === "function") ctx.waitUntil(task);
    else await task;
  };

  return betterAuth({
    appName: "EdSprout Website Studio",
    baseURL,
    secret: env.BETTER_AUTH_SECRET,
    database: env.DB,
    trustedOrigins: [baseURL],
    emailAndPassword: {
      enabled: true,
      disableSignUp: true,
      requireEmailVerification: true,
      minPasswordLength: 12,
      maxPasswordLength: 128,
      customSyntheticUser: ({ coreFields, additionalFields, id }) => ({
        ...coreFields,
        role: "user",
        banned: false,
        banReason: null,
        banExpires: null,
        ...additionalFields,
        id
      }),
      sendResetPassword: async ({ user, url }) => {
        await deliverAuthEmail(user, url, "password-reset");
      }
    },
    emailVerification: {
      sendOnSignUp: true,
      sendVerificationEmail: async ({ user, url }) => {
        await deliverAuthEmail(user, url, "verification");
      }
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
    // Persist counters in D1 so limits do not reset when Worker isolates change.
    rateLimit: {
      enabled: true,
      storage: "database",
      modelName: "rateLimit",
      window: 60,
      max: 120,
      customRules: {
        "/sign-in/email": { window: 60, max: 5 },
        "/request-password-reset": { window: 900, max: 3 },
        "/reset-password": { window: 900, max: 5 },
        "/send-verification-email": { window: 900, max: 3 }
      }
    },
    plugins: [
      admin({
        ac: authAdminAccess,
        roles: {
          admin: platformAdminRole,
          user: standardAuthRole
        }
      })
    ],
    advanced: {
      ipAddress: {
        ipAddressHeaders: ["cf-connecting-ip"]
      },
      useSecureCookies: secureOrigin
    }
  });
}
