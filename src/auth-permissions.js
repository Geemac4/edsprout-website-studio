import { createAccessControl } from "better-auth/plugins/access";
import { defaultStatements } from "better-auth/plugins/admin/access";

// Better Auth's admin plugin is used only for staff-assisted account creation.
// Do not grant the broad default admin permissions: no banning, deleting,
// password changes, session inspection, or impersonation through this plugin.
export const authAdminAccess = createAccessControl(defaultStatements);

export const platformAdminRole = authAdminAccess.newRole({
  user: ["create"]
});

export const standardAuthRole = authAdminAccess.newRole({});
