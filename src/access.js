export async function getMembership(db, tenantId, userId) {
  return db.prepare(
    "SELECT m.role FROM memberships m JOIN tenants t ON t.id = m.tenant_id JOIN users u ON u.id = m.user_id WHERE m.tenant_id = ? AND m.user_id = ? AND t.status = 'active' AND u.status = 'active'"
  ).bind(tenantId, userId).first();
}

export async function isPlatformOperator(db, userId) {
  const row = await db.prepare(
    "SELECT 1 AS allowed FROM platform_operators p JOIN users u ON u.id = p.user_id WHERE p.user_id = ? AND p.status = 'active' AND u.status = 'active'"
  ).bind(userId).first();
  return Boolean(row);
}

export function canEdit(role) {
  return role === "owner" || role === "admin" || role === "editor";
}
