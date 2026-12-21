// Staff-only client onboarding orchestration.
// Better Auth owns credentials; the EdSprout directory and tenant tables own
// application access. A client receives access only after email verification.
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function cleanText(value, max) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

export function validateClientProvisioningInput(input) {
  const displayName = cleanText(input?.displayName, 120);
  const email = cleanText(input?.email, 254).toLowerCase();
  const workspaceName = cleanText(input?.workspaceName, 120);
  const workspaceSlug = cleanText(input?.workspaceSlug, 60);
  const websiteName = cleanText(input?.websiteName, 120);
  const websiteSlug = cleanText(input?.websiteSlug, 60);
  const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

  if (!displayName || !email || !EMAIL_PATTERN.test(email) ||
      !workspaceName || !slugPattern.test(workspaceSlug) ||
      !websiteName || !slugPattern.test(websiteSlug)) {
    return { error: "Provide a client name, valid email, workspace name and slug, and website name and slug." };
  }
  return { value: { displayName, email, workspaceName, workspaceSlug, websiteName, websiteSlug } };
}

function makeUnsharedPassword() {
  const bytes = crypto.getRandomValues(new Uint8Array(36));
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

async function findOrCreateAuthUser(db, auth, email, displayName, requestHeaders) {
  // Direct D1 lookup also makes retries safe if Better Auth created the login
  // but the EdSprout application records were not committed on the first try.
  const existing = await db.prepare(
    "SELECT id, email, name FROM auth_users WHERE lower(trim(email)) = ? LIMIT 1"
  ).bind(email).first();

  if (existing) return existing;

  const created = await auth.api.createUser({
    headers: requestHeaders,
    body: {
      email,
      name: displayName,
      password: makeUnsharedPassword(),
      role: "user"
    }
  });
  const user = created?.user ?? created;
  if (!user || typeof user.id !== "string" || user.email?.toLowerCase() !== email) {
    throw new Error("Authentication account creation did not return a valid account.");
  }
  return user;
}

export async function provisionClientWorkspace(db, auth, input, operatorUserId, appBaseUrl, requestHeaders) {
  const validated = validateClientProvisioningInput(input);
  if (validated.error) return { status: 400, body: { error: "INVALID_INPUT", message: validated.error } };
  if (!db || !auth?.api || typeof auth.api.createUser !== "function" ||
      typeof auth.api.sendVerificationEmail !== "function") {
    return { status: 503, body: { error: "ONBOARDING_NOT_CONFIGURED", message: "Client onboarding is not configured." } };
  }

  const data = validated.value;
  const existingAppUser = await db.prepare(
    "SELECT id FROM users WHERE lower(trim(email)) = ? LIMIT 1"
  ).bind(data.email).first();
  if (existingAppUser) {
    return { status: 409, body: { error: "CLIENT_ALREADY_PROVISIONED", message: "An EdSprout client account already uses that email." } };
  }

  const duplicateWorkspace = await db.prepare(
    "SELECT 1 AS found FROM tenants WHERE slug = ?"
  ).bind(data.workspaceSlug).first();
  if (duplicateWorkspace) {
    return { status: 409, body: { error: "WORKSPACE_SLUG_IN_USE", message: "That workspace address is already in use." } };
  }

  let authUser;
  try {
    authUser = await findOrCreateAuthUser(db, auth, data.email, data.displayName, requestHeaders);
  } catch (error) {
    // Do not disclose Better Auth internals or provider/database messages.
    console.error("EdSprout client identity provisioning failed.");
    return { status: 503, body: { error: "IDENTITY_PROVISIONING_FAILED", message: "The login account could not be prepared. Please retry or contact platform support." } };
  }

  const userId = crypto.randomUUID();
  const tenantId = crypto.randomUUID();
  const websiteId = crypto.randomUUID();
  const now = new Date().toISOString();
  const statements = [
    db.prepare("INSERT INTO users (id, identity_subject, email, display_name, status, created_at) VALUES (?, ?, ?, ?, 'active', ?)")
      .bind(userId, authUser.id, data.email, data.displayName, now),
    db.prepare("INSERT INTO tenants (id, name, slug, status, created_at, updated_at) VALUES (?, ?, ?, 'active', ?, ?)")
      .bind(tenantId, data.workspaceName, data.workspaceSlug, now, now),
    db.prepare("INSERT INTO memberships (tenant_id, user_id, role) VALUES (?, ?, 'owner')")
      .bind(tenantId, userId),
    db.prepare("INSERT INTO websites (id, tenant_id, name, slug, status, created_at, updated_at) VALUES (?, ?, ?, ?, 'draft', ?, ?)")
      .bind(websiteId, tenantId, data.websiteName, data.websiteSlug, now, now),
    db.prepare("INSERT INTO audit_events (id, tenant_id, actor_user_id, action, resource_type, resource_id, metadata_json) VALUES (?, ?, ?, 'client.provisioned', 'tenant', ?, ?)")
      .bind(crypto.randomUUID(), tenantId, operatorUserId, tenantId, JSON.stringify({ clientUserId: userId, websiteId, email: data.email }))
  ];

  try {
    const results = await db.batch(statements);
    if (results.some(result => !result.success || result.meta?.changes !== 1)) {
      throw new Error("Client provisioning transaction did not complete.");
    }
  } catch {
    // The auth identity is deliberately retained. A retry finds that identity
    // by normalized email and safely completes the EdSprout-side records.
    console.error("EdSprout client directory provisioning needs retry.");
    return { status: 503, body: { error: "CLIENT_RECORDS_PENDING", message: "The login identity was prepared, but the workspace records need to be completed. Retry this onboarding request." } };
  }

  let verificationRequested = false;
  try {
    await auth.api.sendVerificationEmail({
      body: {
        email: data.email,
        callbackURL: new URL("/?verified=1", appBaseUrl).toString()
      }
    });
    verificationRequested = true;
  } catch {
    console.error("EdSprout client verification email request failed.");
  }

  return {
    status: 201,
    body: {
      created: true,
      verificationRequested,
      client: { id: userId, email: data.email, displayName: data.displayName },
      workspace: { id: tenantId, name: data.workspaceName, slug: data.workspaceSlug },
      website: { id: websiteId, name: data.websiteName, slug: data.websiteSlug, status: "draft" }
    }
  };
}
