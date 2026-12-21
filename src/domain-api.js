import { json, errorResponse } from "./http.js";
import { buildDnsVerificationRecord, normalizeHostname } from "./domain-validation.js";

const MAX_DOMAINS_PER_WEBSITE = 5;

function hashToken(token) {
  return crypto.subtle.digest("SHA-256", new TextEncoder().encode(token))
    .then(bytes => [...new Uint8Array(bytes)].map(value => value.toString(16).padStart(2, "0")).join(""));
}

function createToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return [...bytes].map(value => value.toString(16).padStart(2, "0")).join("");
}

function safeDomain(row) {
  return {
    id: row.id,
    hostname: row.hostname,
    status: row.status,
    certificateStatus: row.certificate_status,
    isPrimary: Boolean(row.is_primary),
    createdAt: row.created_at,
    verifiedAt: row.verified_at,
    activatedAt: row.activated_at
  };
}

export async function listWebsiteDomains(db, tenantId, websiteId) {
  const rows = await db.prepare(
    "SELECT id, hostname, status, certificate_status, is_primary, created_at, verified_at, activated_at FROM custom_domains WHERE tenant_id = ? AND website_id = ? AND status <> 'removed' ORDER BY created_at DESC"
  ).bind(tenantId, websiteId).all();
  return (rows.results ?? []).map(safeDomain);
}

export async function addWebsiteDomain(db, input) {
  let hostname;
  try { hostname = normalizeHostname(input.hostname); }
  catch (error) { return { response: errorResponse(400, "INVALID_HOSTNAME", error.message) }; }

  const existingCount = await db.prepare(
    "SELECT COUNT(*) AS total FROM custom_domains WHERE tenant_id = ? AND website_id = ? AND status <> 'removed'"
  ).bind(input.tenantId, input.websiteId).first();
  if ((existingCount?.total ?? 0) >= MAX_DOMAINS_PER_WEBSITE) {
    return { response: errorResponse(409, "DOMAIN_LIMIT_REACHED", "A website can have up to five connected domains.") };
  }

  const token = createToken();
  const tokenHash = await hashToken(token);
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const statements = [
    db.prepare("INSERT INTO custom_domains (id, tenant_id, website_id, hostname, status, verification_token_hash, created_by, created_at) SELECT ?, ?, ?, ?, 'pending_verification', ?, ?, ? WHERE EXISTS (SELECT 1 FROM websites WHERE tenant_id = ? AND id = ?) AND EXISTS (SELECT 1 FROM memberships WHERE tenant_id = ? AND user_id = ? AND role IN ('owner','admin'))")
      .bind(id, input.tenantId, input.websiteId, hostname, tokenHash, input.userId, now, input.tenantId, input.websiteId, input.tenantId, input.userId),
    db.prepare("INSERT INTO audit_events (id, tenant_id, actor_user_id, action, resource_type, resource_id, metadata_json) SELECT ?, ?, ?, 'domain.verification_started', 'custom_domain', ?, ? WHERE EXISTS (SELECT 1 FROM custom_domains WHERE id = ?)")
      .bind(crypto.randomUUID(), input.tenantId, input.userId, id, JSON.stringify({ hostname }), id)
  ];
  try {
    const results = await db.batch(statements);
    if (results.some(result => !result.success) || results[0]?.meta?.changes !== 1) {
      return { response: errorResponse(409, "DOMAIN_CREATE_FAILED", "The domain could not be reserved. Check whether it is already connected to another website.") };
    }
  } catch (error) {
    if (/UNIQUE|constraint/i.test(error?.message ?? "")) {
      return { response: errorResponse(409, "DOMAIN_ALREADY_CLAIMED", "That domain is already connected or awaiting verification.") };
    }
    throw error;
  }

  return {
    domain: { id, hostname, status: "pending_verification" },
    dnsRecord: buildDnsVerificationRecord(hostname, token)
  };
}

export async function lookupTxtRecords(name, fetcher = fetch) {
  const url = new URL("https://cloudflare-dns.com/dns-query");
  url.searchParams.set("name", name);
  url.searchParams.set("type", "TXT");
  const response = await fetcher(url, { headers: { accept: "application/dns-json" } });
  if (!response.ok) throw Object.assign(new Error("The DNS lookup service is temporarily unavailable."), { status: 503, code: "DNS_LOOKUP_UNAVAILABLE" });
  const body = await response.json();
  if (body.Status !== 0) return [];
  return (body.Answer ?? []).filter(answer => answer.type === 16).map(answer =>
    String(answer.data ?? "").replace(/^"|"$/g, "").replace(/"\s*"/g, "")
  );
}

export async function verifyWebsiteDomain(db, input, fetcher = fetch) {
  const row = await db.prepare(
    "SELECT id, hostname, status, verification_token_hash FROM custom_domains WHERE tenant_id = ? AND website_id = ? AND id = ?"
  ).bind(input.tenantId, input.websiteId, input.domainId).first();
  if (!row || row.status !== "pending_verification") {
    return { response: errorResponse(404, "DOMAIN_NOT_FOUND", "A pending domain verification was not found.") };
  }

  const recordName = "_edsprout-verify." + row.hostname;
  const records = await lookupTxtRecords(recordName, fetcher);
  const expectedPrefix = "edsprout-domain-verification=";
  const matching = records.find(value => value.startsWith(expectedPrefix));
  if (!matching) {
    return { response: errorResponse(409, "DNS_RECORD_NOT_FOUND", "The EdSprout TXT record was not found yet. Check the DNS record and try again.") };
  }
  const actualHash = await hashToken(matching.slice(expectedPrefix.length));
  if (actualHash !== row.verification_token_hash) {
    return { response: errorResponse(409, "DNS_RECORD_MISMATCH", "A TXT record exists, but it does not match this domain's EdSprout verification token.") };
  }

  const now = new Date().toISOString();
  const statements = [
    db.prepare("UPDATE custom_domains SET status = 'pending_provider', verified_at = ? WHERE id = ? AND tenant_id = ? AND website_id = ? AND status = 'pending_verification' AND verification_token_hash = ?")
      .bind(now, input.domainId, input.tenantId, input.websiteId, row.verification_token_hash),
    db.prepare("INSERT INTO audit_events (id, tenant_id, actor_user_id, action, resource_type, resource_id, metadata_json) SELECT ?, ?, ?, 'domain.ownership_verified', 'custom_domain', ?, ? WHERE EXISTS (SELECT 1 FROM custom_domains WHERE id = ? AND status = 'pending_provider')")
      .bind(crypto.randomUUID(), input.tenantId, input.userId, input.domainId, JSON.stringify({ hostname: row.hostname }), input.domainId)
  ];
  const results = await db.batch(statements);
  if (results.some(result => !result.success) || results[0]?.meta?.changes !== 1) {
    return { response: errorResponse(409, "DOMAIN_STATE_CHANGED", "The domain status changed. Refresh the page and try again.") };
  }
  return { domain: { id: input.domainId, hostname: row.hostname, status: "pending_provider", verifiedAt: now, providerSetupRequired: true } };
}

export async function removeUnverifiedWebsiteDomain(db, input) {
  const now = new Date().toISOString();
  const statements = [
    db.prepare("UPDATE custom_domains SET status = 'removed', removed_at = ? WHERE id = ? AND tenant_id = ? AND website_id = ? AND status = 'pending_verification'")
      .bind(now, input.domainId, input.tenantId, input.websiteId),
    db.prepare("INSERT INTO audit_events (id, tenant_id, actor_user_id, action, resource_type, resource_id, metadata_json) SELECT ?, ?, ?, 'domain.verification_cancelled', 'custom_domain', ?, '{}' WHERE EXISTS (SELECT 1 FROM custom_domains WHERE id = ? AND status = 'removed')")
      .bind(crypto.randomUUID(), input.tenantId, input.userId, input.domainId, input.domainId)
  ];
  const results = await db.batch(statements);
  if (results.some(result => !result.success) || results[0]?.meta?.changes !== 1) {
    return { response: errorResponse(409, "DOMAIN_CANNOT_BE_REMOVED", "Only a domain awaiting DNS verification can be removed here. Provider-connected domains require a safe disconnection process.") };
  }
  return { removed: true };
}
