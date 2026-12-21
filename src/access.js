export async function getMembership(db, tenantId, userId) {
  return db.prepare(
    "SELECT m.role FROM memberships m JOIN tenants t ON t.id = m.tenant_id JOIN users u ON u.id = m.user_id WHERE m.tenant_id = ? AND m.user_id = ? AND t.status = 'active' AND u.status = 'active'"
  ).bind(tenantId, userId).first();
}
export function canEdit(role) {
  return role === "owner" || role === "admin" || role === "editor";
}
