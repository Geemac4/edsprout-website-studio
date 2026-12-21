import Database from "better-sqlite3";
import { betterAuth } from "better-auth";
import { admin } from "better-auth/plugins";
import { authAdminAccess, platformAdminRole, standardAuthRole } from "./auth-permissions.js";

// This isolated in-memory SQLite config exists only to generate Better Auth's
// schema using the exact pinned release. It is never used by the Worker.
const database = new Database(":memory:");

export const auth = betterAuth({
  database,
  appName: "EdSprout Website Studio",
  emailAndPassword: {
    enabled: true,
    disableSignUp: true,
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
    })
  },
  user: { modelName: "auth_users" },
  session: { modelName: "auth_sessions" },
  account: { modelName: "auth_accounts" },
  verification: { modelName: "auth_verifications" },
  plugins: [
    admin({
      ac: authAdminAccess,
      roles: {
        admin: platformAdminRole,
        user: standardAuthRole
      }
    })
  ]
});
