import { errorResponse } from "./http.js";
import { buildDnsVerificationRecord, normalizeHostname } from "./domain-validation.js";
import { createOrFindCloudflareHostname, getCloudflareHostname, deleteCloudflareHostname, lookupCnameTargets, isCloudflareHostnameReady } from "./cloudflare-saas.js";

const MAX_DOMAINS_PER_WEBSITE = 5;
const VERIFICATION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

function hashToken(token) {
  return crypto.subtle.digest("SHA-256", new TextEncoder().encode(token))
    .then(bytes => [...new Uint8Array(bytes)].map(value => value.toString(16).padStart(2, "0")).join(""));
}

function constantTimeEqual(left, right) {
  if (typeof left !== "string" || typeof right !== "string" || left.length !== right.length) return false;
  let difference = 0;
  for (let index = 0; index < left.length; index += 1) difference |= left.charCodeAt(index) ^ right.charCodeAt(index);
  return difference === 0;
}

function createToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return [...bytes].map(value => value.toString(16).padStart(2, "0")).join("");
}

function safeDomain(row, includeProviderDetails = false) {
  const value = {
    id: row.id, hostname: row.hostname, status: row.status,
    certificateStatus: row.certificate_status, isPrimary: Boolean(row.is_primary),
    createdAt: row.created_at, verifiedAt: row.verified_at, activatedAt: row.activated_at,
    providerProvisioned: Boolean(row.provider_hostname_id),
    removalPending: Boolean(row.removal_requested_at),
    providerHostnameStatus: row.provider_hostname_status ?? null,
    cnameTarget: row.provider_cname_target ?? null
  };
  if (includeProviderDetails) {
    try { value.providerValidationRecords = JSON.parse(row.provider_validation_json ?? "[]"); }
    catch { value.providerValidationRecords = []; }
    try { value.providerOwnershipVerification = row.provider_ownership_json ? JSON.parse(row.provider_ownership_json) : null; }
    catch { value.providerOwnershipVerification = null; }
  }
  return value;
}

export async function listWebsiteDomains(db, tenantId, websiteId, includeProviderDetails = false) {
  const rows = await db.prepare(
    "SELECT id, hostname, status, certificate_status, is_primary, created_at, verified_at, activated_at, provider_hostname_id, provider_hostname_status, provider_validation_json, provider_ownership_json, provider_cname_target, removal_requested_at FROM custom_domains WHERE tenant_id = ? AND website_id = ? AND status <> 'removed' ORDER BY created_at DESC"
  ).bind(tenantId, websiteId).all();
  return (rows.results ?? []).map(row => safeDomain(row, includeProviderDetails));
}

export async function addWebsiteDomain(db, input) {
  let hostname;
  try { hostname = normalizeHostname(input.hostname); }
  catch (error) { return { response: errorResponse(400, "INVALID_HOSTNAME", error.message) }; }

  const reservedBases = Array.isArray(input.reservedHostnames) ? input.reservedHostnames : [];
  for (const candidate of reservedBases) {
    try {
      const reserved = normalizeHostname(candidate);
      if (hostname === reserved || hostname.endsWith("." + reserved)) {
        return { response: errorResponse(400, "EDSPROUT_HOSTNAME_RESERVED", "That address belongs to EdSprout's own platform. Connect a domain your business controls instead.") };
      }
    } catch {
      // Ignore invalid optional reserved-host configuration and keep normal validation strict.
    }
  }

  const token = createToken();
  const tokenHash = await hashToken(token);
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const expiresAt = new Date(Date.now() + VERIFICATION_TTL_MS).toISOString();
  const statements = [
    db.prepare("INSERT INTO custom_domains (id, tenant_id, website_id, hostname, status, verification_token_hash, created_by, created_at, verification_expires_at) SELECT ?, ?, ?, ?, 'pending_verification', ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM websites WHERE tenant_id = ? AND id = ?) AND EXISTS (SELECT 1 FROM memberships WHERE tenant_id = ? AND user_id = ? AND role IN ('owner','admin')) AND (SELECT COUNT(*) FROM custom_domains WHERE tenant_id = ? AND website_id = ? AND status <> 'removed') < ?")
      .bind(id, input.tenantId, input.websiteId, hostname, tokenHash, input.userId, now, expiresAt, input.tenantId, input.websiteId, input.tenantId, input.userId, input.tenantId, input.websiteId, MAX_DOMAINS_PER_WEBSITE),
    db.prepare("INSERT INTO audit_events (id, tenant_id, actor_user_id, action, resource_type, resource_id, metadata_json) SELECT ?, ?, ?, 'domain.verification_started', 'custom_domain', ?, ? WHERE EXISTS (SELECT 1 FROM custom_domains WHERE id = ?)")
      .bind(crypto.randomUUID(), input.tenantId, input.userId, id, JSON.stringify({ hostname }), id)
  ];
  try {
    const results = await db.batch(statements);
    if (results.some(result => !result.success) || results[0]?.meta?.changes !== 1) {
      return { response: errorResponse(409, "DOMAIN_CREATE_FAILED", "The domain could not be reserved. Check whether it is already connected, awaiting verification, or that this website has reached its five-domain limit.") };
    }
  } catch (error) {
    if (/UNIQUE|constraint/i.test(error?.message ?? "")) {
      return { response: errorResponse(409, "DOMAIN_ALREADY_CLAIMED", "That domain is already connected or awaiting verification.") };
    }
    throw error;
  }

  return {
    domain: { id, hostname, status: "pending_verification", verificationExpiresAt: expiresAt },
    dnsRecord: buildDnsVerificationRecord(hostname, token)
  };
}

export async function lookupTxtRecords(name, fetcher = fetch) {
  const url = new URL("https://cloudflare-dns.com/dns-query");
  url.searchParams.set("name", name);
  url.searchParams.set("type", "TXT");
  let response;
  try { response = await fetcher(url, { headers: { accept: "application/dns-json" } }); }
  catch { throw Object.assign(new Error("The DNS lookup service is temporarily unavailable."), { status: 503, code: "DNS_LOOKUP_UNAVAILABLE" }); }
  if (!response.ok) throw Object.assign(new Error("The DNS lookup service is temporarily unavailable."), { status: 503, code: "DNS_LOOKUP_UNAVAILABLE" });
  const body = await response.json();
  if (body.Status !== 0) return [];
  return (body.Answer ?? []).filter(answer => answer.type === 16).map(answer =>
    String(answer.data ?? "").replace(/^"|"$/g, "").replace(/"\s*"/g, "")
  );
}

export async function verifyWebsiteDomain(db, input, fetcher = fetch) {
  const row = await db.prepare(
    "SELECT id, hostname, status, verification_token_hash, verification_expires_at FROM custom_domains WHERE tenant_id = ? AND website_id = ? AND id = ?"
  ).bind(input.tenantId, input.websiteId, input.domainId).first();
  if (!row || row.status !== "pending_verification") {
    return { response: errorResponse(404, "DOMAIN_NOT_FOUND", "A pending domain verification was not found.") };
  }
  if (!row.verification_expires_at || Date.parse(row.verification_expires_at) <= Date.now()) {
    return { response: errorResponse(410, "DNS_CHALLENGE_EXPIRED", "This DNS verification request has expired. Remove it and add the domain again to receive a fresh TXT record.") };
  }

  const records = await lookupTxtRecords("_edsprout-verify." + row.hostname, fetcher);
  const expectedPrefix = "edsprout-domain-verification=";
  const matching = records.find(value => value.startsWith(expectedPrefix));
  if (!matching) {
    return { response: errorResponse(409, "DNS_RECORD_NOT_FOUND", "The EdSprout TXT record was not found yet. Check the DNS record and try again.") };
  }
  const actualHash = await hashToken(matching.slice(expectedPrefix.length));
  if (!constantTimeEqual(actualHash, row.verification_token_hash)) {
    return { response: errorResponse(409, "DNS_RECORD_MISMATCH", "A TXT record exists, but it does not match this domain's EdSprout verification token.") };
  }

  const now = new Date().toISOString();
  const statements = [
    db.prepare("UPDATE custom_domains SET status = 'pending_provider', verified_at = ? WHERE id = ? AND tenant_id = ? AND website_id = ? AND status = 'pending_verification' AND verification_token_hash = ? AND verification_expires_at > ?")
      .bind(now, input.domainId, input.tenantId, input.websiteId, row.verification_token_hash, now),
    db.prepare("INSERT INTO audit_events (id, tenant_id, actor_user_id, action, resource_type, resource_id, metadata_json) SELECT ?, ?, ?, 'domain.ownership_verified', 'custom_domain', ?, ? WHERE EXISTS (SELECT 1 FROM custom_domains WHERE id = ? AND status = 'pending_provider')")
      .bind(crypto.randomUUID(), input.tenantId, input.userId, input.domainId, JSON.stringify({ hostname: row.hostname }), input.domainId)
  ];
  const results = await db.batch(statements);
  if (results.some(result => !result.success) || results[0]?.meta?.changes !== 1) {
    return { response: errorResponse(409, "DOMAIN_STATE_CHANGED", "The domain status changed or its verification expired. Refresh the page and try again.") };
  }
  return { domain: { id: input.domainId, hostname: row.hostname, status: "pending_provider", verifiedAt: now, providerSetupRequired: true } };
}

export async function removeUnverifiedWebsiteDomain(db, input) {
  const statements = [
    db.prepare("INSERT INTO audit_events (id, tenant_id, actor_user_id, action, resource_type, resource_id, metadata_json) SELECT ?, ?, ?, 'domain.verification_cancelled', 'custom_domain', ?, '{}' WHERE EXISTS (SELECT 1 FROM custom_domains WHERE id = ? AND tenant_id = ? AND website_id = ? AND status = 'pending_verification')")
      .bind(crypto.randomUUID(), input.tenantId, input.userId, input.domainId, input.domainId, input.tenantId, input.websiteId),
    db.prepare("DELETE FROM custom_domains WHERE id = ? AND tenant_id = ? AND website_id = ? AND status = 'pending_verification'")
      .bind(input.domainId, input.tenantId, input.websiteId)
  ];
  const results = await db.batch(statements);
  if (results.some(result => !result.success) || results[1]?.meta?.changes !== 1) {
    return { response: errorResponse(409, "DOMAIN_CANNOT_BE_REMOVED", "Only a domain awaiting DNS verification can be removed here. Provider-connected domains require a safe disconnection process.") };
  }
  return { removed: true };
}


export async function removeWebsiteDomain(db, env, input, fetcher = fetch) {
  const row = await db.prepare(
    "SELECT id, hostname, status, provider_hostname_id, removal_requested_at FROM custom_domains WHERE id = ? AND tenant_id = ? AND website_id = ?"
  ).bind(input.domainId, input.tenantId, input.websiteId).first();
  if (!row) return { response: errorResponse(404, "DOMAIN_NOT_FOUND", "Domain not found.") };
  if (row.status === "pending_verification" && !row.provider_hostname_id) {
    return removeUnverifiedWebsiteDomain(db, input);
  }

  if (!row.provider_hostname_id) {
    const now = new Date().toISOString();
    const statements = [
      db.prepare("INSERT INTO audit_events (id, tenant_id, actor_user_id, action, resource_type, resource_id, metadata_json) SELECT ?, ?, ?, 'domain.removed', 'custom_domain', ?, ? WHERE EXISTS (SELECT 1 FROM custom_domains WHERE id = ? AND tenant_id = ? AND website_id = ? AND provider_hostname_id IS NULL AND removal_requested_at IS NULL)")
        .bind(crypto.randomUUID(), input.tenantId, input.userId, input.domainId, JSON.stringify({ hostname: row.hostname }), input.domainId, input.tenantId, input.websiteId),
      db.prepare("DELETE FROM custom_domains WHERE id = ? AND tenant_id = ? AND website_id = ? AND provider_hostname_id IS NULL AND removal_requested_at IS NULL")
        .bind(input.domainId, input.tenantId, input.websiteId)
    ];
    const results = await db.batch(statements);
    if (results.some(result => !result.success) || results[1]?.meta?.changes !== 1) {
      return { response: errorResponse(409, "DOMAIN_STATE_CHANGED", "The domain changed while it was being removed. Refresh and try again.") };
    }
    return { removed: true };
  }

  const removalTime = row.removal_requested_at || new Date().toISOString();
  const claimed = await db.batch([
    db.prepare("UPDATE custom_domains SET status = 'failed', certificate_status = 'failed', is_primary = 0, removal_requested_at = COALESCE(removal_requested_at, ?) WHERE id = ? AND tenant_id = ? AND website_id = ? AND provider_hostname_id = ? AND status IN ('pending_provider','active','failed')")
      .bind(removalTime, input.domainId, input.tenantId, input.websiteId, row.provider_hostname_id),
    db.prepare("INSERT INTO audit_events (id, tenant_id, actor_user_id, action, resource_type, resource_id, metadata_json) SELECT ?, ?, ?, 'domain.disconnection_started', 'custom_domain', ?, ? WHERE EXISTS (SELECT 1 FROM custom_domains WHERE id = ? AND provider_hostname_id = ? AND removal_requested_at IS NOT NULL)")
      .bind(crypto.randomUUID(), input.tenantId, input.userId, input.domainId, JSON.stringify({ hostname: row.hostname }), input.domainId, row.provider_hostname_id)
  ]);
  if (claimed.some(result => !result.success) || claimed[0]?.meta?.changes !== 1) {
    if (!row.removal_requested_at) return { response: errorResponse(409, "DOMAIN_STATE_CHANGED", "The domain changed before disconnection could begin. Refresh and try again.") };
  }

  try {
    await deleteCloudflareHostname(env, row.provider_hostname_id, fetcher);
  } catch {
    return { response: errorResponse(503, "DOMAIN_CLEANUP_PENDING", "The domain has been taken offline in EdSprout, but the hosting provider has not confirmed removal yet. Retry removal later; the hostname will remain reserved until cleanup succeeds.") };
  }

  const completed = await db.batch([
    db.prepare("INSERT INTO audit_events (id, tenant_id, actor_user_id, action, resource_type, resource_id, metadata_json) SELECT ?, ?, ?, 'domain.removed', 'custom_domain', ?, ? WHERE EXISTS (SELECT 1 FROM custom_domains WHERE id = ? AND tenant_id = ? AND website_id = ? AND provider_hostname_id = ? AND removal_requested_at IS NOT NULL)")
      .bind(crypto.randomUUID(), input.tenantId, input.userId, input.domainId, JSON.stringify({ hostname: row.hostname }), input.domainId, input.tenantId, input.websiteId, row.provider_hostname_id),
    db.prepare("DELETE FROM custom_domains WHERE id = ? AND tenant_id = ? AND website_id = ? AND provider_hostname_id = ? AND removal_requested_at IS NOT NULL")
      .bind(input.domainId, input.tenantId, input.websiteId, row.provider_hostname_id)
  ]);
  if (completed.some(result => !result.success) || completed[1]?.meta?.changes !== 1) {
    return { response: errorResponse(503, "DOMAIN_CLEANUP_PENDING", "The hosting provider confirmed removal, but EdSprout could not finish its cleanup record. Retry removal to safely complete it.") };
  }
  return { removed: true };
}


export async function provisionCloudflareDomain(db, env, input, fetcher = fetch) {
  const row = await db.prepare(
    "SELECT id, hostname, status, provider_hostname_id, removal_requested_at FROM custom_domains WHERE id = ? AND tenant_id = ? AND website_id = ?"
  ).bind(input.domainId, input.tenantId, input.websiteId).first();
  if (!row || row.removal_requested_at || row.status !== "pending_provider") {
    return { response: errorResponse(409, "DOMAIN_NOT_READY_FOR_PROVIDER", "Verify domain ownership before starting hosting setup.") };
  }
  const provider = row.provider_hostname_id
    ? await getCloudflareHostname(env, row.provider_hostname_id, fetcher)
    : await createOrFindCloudflareHostname(env, row, fetcher);

  const now = new Date().toISOString();
  const statements = [
    db.prepare("UPDATE custom_domains SET provider_hostname_id = ?, provider_hostname_status = ?, certificate_status = ?, provider_validation_json = ?, provider_ownership_json = ?, provider_cname_target = ?, provider_checked_at = ? WHERE id = ? AND tenant_id = ? AND website_id = ? AND status = 'pending_provider'")
      .bind(provider.providerHostnameId, provider.hostnameStatus, provider.certificateStatus, JSON.stringify(provider.validationRecords), provider.ownershipVerification ? JSON.stringify(provider.ownershipVerification) : null, provider.cname.value, now, input.domainId, input.tenantId, input.websiteId),
    db.prepare("INSERT INTO audit_events (id, tenant_id, actor_user_id, action, resource_type, resource_id, metadata_json) SELECT ?, ?, ?, 'domain.provider_setup_started', 'custom_domain', ?, ? WHERE EXISTS (SELECT 1 FROM custom_domains WHERE id = ? AND provider_hostname_id = ?)")
      .bind(crypto.randomUUID(), input.tenantId, input.userId, input.domainId, JSON.stringify({ hostname: row.hostname }), input.domainId, provider.providerHostnameId)
  ];
  const results = await db.batch(statements);
  if (results.some(result => !result.success) || results[0]?.meta?.changes !== 1) {
    // If removal raced with provider creation, do not leave an orphaned hostname behind.
    try { await deleteCloudflareHostname(env, provider.providerHostnameId, fetcher); } catch { /* retry/operations review may be needed if provider cleanup is unavailable */ }
    throw Object.assign(new Error("The provider setup result could not be saved. Refresh the domain and retry safely."), { status: 409, code: "DOMAIN_PROVIDER_SAVE_FAILED" });
  }
  return {
    domain: {
      id: input.domainId, hostname: row.hostname, status: "pending_provider",
      providerHostnameStatus: provider.hostnameStatus,
      certificateStatus: provider.certificateStatus,
      providerValidationRecords: provider.validationRecords,
      providerOwnershipVerification: provider.ownershipVerification,
      cname: provider.cname
    }
  };
}

export async function refreshCloudflareDomain(db, env, input, fetcher = fetch) {
  const row = await db.prepare(
    "SELECT id, hostname, status, provider_hostname_id, removal_requested_at FROM custom_domains WHERE id = ? AND tenant_id = ? AND website_id = ?"
  ).bind(input.domainId, input.tenantId, input.websiteId).first();
  if (!row || row.removal_requested_at || !row.provider_hostname_id || !["pending_provider", "active", "failed"].includes(row.status)) {
    return { response: errorResponse(409, "DOMAIN_PROVIDER_NOT_STARTED", "Hosting setup has not been started for this domain yet.") };
  }

  const provider = await getCloudflareHostname(env, row.provider_hostname_id, fetcher);
  const cnameTargets = await lookupCnameTargets(row.hostname, fetcher);
  const expectedTarget = String(env.CLOUDFLARE_SAAS_TARGET ?? "").toLowerCase().replace(/[.]$/, "");
  const ready = isCloudflareHostnameReady(provider, cnameTargets, row.hostname, expectedTarget);
  const now = new Date().toISOString();
  const nextStatus = ready ? "active" : row.status === "active" ? "failed" : row.status;
  const statements = [
    db.prepare("UPDATE custom_domains SET status = ?, certificate_status = ?, provider_hostname_status = ?, provider_validation_json = ?, provider_ownership_json = ?, provider_cname_target = ?, provider_checked_at = ?, activated_at = CASE WHEN ? = 'active' THEN COALESCE(activated_at, ?) ELSE activated_at END, is_primary = CASE WHEN ? = 'active' AND NOT EXISTS (SELECT 1 FROM custom_domains WHERE tenant_id = ? AND website_id = ? AND status = 'active' AND is_primary = 1 AND id <> ?) THEN 1 ELSE is_primary END WHERE id = ? AND tenant_id = ? AND website_id = ? AND provider_hostname_id = ? AND status IN ('pending_provider','active','failed') AND removal_requested_at IS NULL")
      .bind(nextStatus, provider.certificateStatus, provider.hostnameStatus, JSON.stringify(provider.validationRecords), provider.ownershipVerification ? JSON.stringify(provider.ownershipVerification) : null, provider.cname.value, now, nextStatus, now, nextStatus, input.tenantId, input.websiteId, input.domainId, input.domainId, input.tenantId, input.websiteId, row.provider_hostname_id),
    db.prepare("INSERT INTO audit_events (id, tenant_id, actor_user_id, action, resource_type, resource_id, metadata_json) SELECT ?, ?, ?, 'domain.activated', 'custom_domain', ?, ? WHERE EXISTS (SELECT 1 FROM custom_domains WHERE id = ? AND status = 'active' AND activated_at = ?)")
      .bind(crypto.randomUUID(), input.tenantId, input.userId, input.domainId, JSON.stringify({ hostname: row.hostname }), input.domainId, now)
  ];
  const results = await db.batch(statements);
  if (results.some(result => !result.success) || results[0]?.meta?.changes !== 1) {
    throw Object.assign(new Error("The provider status could not be saved. Refresh the page and try again."), { status: 409, code: "DOMAIN_PROVIDER_REFRESH_FAILED" });
  }
  return {
    domain: {
      id: input.domainId, hostname: row.hostname, status: nextStatus,
      providerHostnameStatus: provider.hostnameStatus,
      certificateStatus: provider.certificateStatus,
      cnameVerified: cnameTargets.includes(expectedTarget),
      ready,
      message: ready ? "Domain and TLS certificate are ready." : "Waiting for Cloudflare hostname activation, certificate deployment, and the DNS CNAME record."
    }
  };
}
