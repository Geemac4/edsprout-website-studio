import { normalizeHostname } from "./domain-validation.js";

const API_BASE = "https://api.cloudflare.com/client/v4";

function config(env) {
  const token = env?.CLOUDFLARE_API_TOKEN;
  const zoneId = env?.CLOUDFLARE_ZONE_ID;
  const target = env?.CLOUDFLARE_SAAS_TARGET;
  if (typeof token !== "string" || token.length < 20 ||
      typeof zoneId !== "string" || !/^[a-f0-9]{32}$/i.test(zoneId) ||
      typeof target !== "string" || !target.trim()) {
    throw Object.assign(new Error("Cloudflare domain hosting is not configured yet."), { status: 503, code: "CLOUDFLARE_NOT_CONFIGURED" });
  }
  let normalizedTarget;
  try { normalizedTarget = normalizeHostname(target); }
  catch { throw Object.assign(new Error("The Cloudflare SaaS CNAME target is not a valid hostname."), { status: 503, code: "CLOUDFLARE_NOT_CONFIGURED" }); }
  return { token, zoneId, target: normalizedTarget };
}

export function isCloudflareConfigured(env) {
  try { config(env); return true; }
  catch { return false; }
}

async function apiRequest(env, path, options = {}, fetcher = fetch) {
  const { token } = config(env);
  let response;
  try {
    response = await fetcher(API_BASE + path, {
      method: options.method ?? "GET",
      headers: {
        authorization: "Bearer " + token,
        "content-type": "application/json"
      },
      ...(options.body ? { body: JSON.stringify(options.body) } : {})
    });
  } catch {
    throw Object.assign(new Error("Cloudflare could not be reached. Try again shortly."), { status: 503, code: "CLOUDFLARE_UNAVAILABLE" });
  }
  let payload;
  try { payload = await response.json(); }
  catch { throw Object.assign(new Error("Cloudflare returned an unreadable response."), { status: 502, code: "CLOUDFLARE_BAD_RESPONSE" }); }
  if (!response.ok || payload.success !== true) {
    throw Object.assign(new Error("Cloudflare could not complete the domain request. Check the provider setup and try again."), { status: 502, code: "CLOUDFLARE_REQUEST_FAILED", providerHttpStatus: response.status });
  }
  return payload.result;
}

function hostnameDetails(result, target) {
  const ssl = result?.ssl ?? {};
  const validationRecords = Array.isArray(ssl.validation_records) ? ssl.validation_records : [];
  return {
    providerHostnameId: result?.id,
    hostnameStatus: result?.status ?? "pending",
    certificateStatus: ssl.status === "active" ? "active" : ssl.status === "failed" ? "failed" : "pending",
    validationRecords: validationRecords
      .filter(record => record && typeof record.txt_name === "string" && typeof record.txt_value === "string")
      .map(record => ({ type: "TXT", name: record.txt_name, value: record.txt_value, status: record.status ?? "pending" })),
    ownershipVerification: result?.ownership_verification &&
      typeof result.ownership_verification.name === "string" &&
      typeof result.ownership_verification.value === "string"
      ? {
          type: result.ownership_verification.type ?? "TXT",
          name: result.ownership_verification.name,
          value: result.ownership_verification.value
        }
      : null,
    cname: { type: "CNAME", name: result?.hostname, value: target }
  };
}

export async function createOrFindCloudflareHostname(env, domain, fetcher = fetch) {
  const { zoneId, target } = config(env);
  const query = new URLSearchParams({ hostname: domain.hostname });
  const existing = await apiRequest(env, "/zones/" + zoneId + "/custom_hostnames?" + query.toString(), {}, fetcher);
  const match = Array.isArray(existing) ? existing.find(item => item.hostname?.toLowerCase() === domain.hostname.toLowerCase()) : null;
  let result;
  if (match) {
    if (match.custom_metadata?.edsprout_domain_id !== domain.id) {
      throw Object.assign(new Error("This hostname is already registered with the hosting provider outside this EdSprout record."), { status: 409, code: "CLOUDFLARE_HOSTNAME_CONFLICT" });
    }
    result = match;
  } else {
    result = await apiRequest(env, "/zones/" + zoneId + "/custom_hostnames", {
      method: "POST",
      body: {
        hostname: domain.hostname,
        custom_metadata: { edsprout_domain_id: domain.id },
        ssl: { method: "txt", type: "dv", settings: { min_tls_version: "1.2" } }
      }
    }, fetcher);
  }

  if (!result?.id) {
    throw Object.assign(new Error("Cloudflare did not return a custom hostname ID."), { status: 502, code: "CLOUDFLARE_BAD_RESPONSE" });
  }
  // Cloudflare notes that validation records may not be present in the create response.
  if (!result.ssl?.validation_records?.length || !result.ownership_verification) {
    try {
      result = await apiRequest(env, "/zones/" + zoneId + "/custom_hostnames/" + encodeURIComponent(result.id), {}, fetcher);
    } catch {
      // Keep the create result; a later refresh can retrieve provider validation records.
    }
  }
  return hostnameDetails(result, target);
}

export async function getCloudflareHostname(env, providerHostnameId, fetcher = fetch) {
  const { zoneId, target } = config(env);
  const result = await apiRequest(
    env,
    "/zones/" + zoneId + "/custom_hostnames/" + encodeURIComponent(providerHostnameId),
    {},
    fetcher
  );
  return hostnameDetails(result, target);
}

export async function lookupCnameTargets(hostname, fetcher = fetch) {
  const url = new URL("https://cloudflare-dns.com/dns-query");
  url.searchParams.set("name", hostname);
  url.searchParams.set("type", "CNAME");
  let response;
  try { response = await fetcher(url, { headers: { accept: "application/dns-json" } }); }
  catch { throw Object.assign(new Error("The DNS lookup service is temporarily unavailable."), { status: 503, code: "DNS_LOOKUP_UNAVAILABLE" }); }
  if (!response.ok) throw Object.assign(new Error("The DNS lookup service is temporarily unavailable."), { status: 503, code: "DNS_LOOKUP_UNAVAILABLE" });
  const payload = await response.json();
  if (payload.Status !== 0) return [];
  return (payload.Answer ?? []).filter(answer => answer.type === 5).map(answer =>
    String(answer.data ?? "").toLowerCase().replace(/[.]$/, "")
  );
}

export function isCloudflareHostnameReady(provider, cnameTargets, hostname, expectedTarget) {
  return provider?.hostnameStatus === "active" &&
    provider?.certificateStatus === "active" &&
    cnameTargets.includes(expectedTarget.toLowerCase().replace(/[.]$/, "")) &&
    Boolean(hostname);
}


export async function deleteCloudflareHostname(env, providerHostnameId, fetcher = fetch) {
  const { zoneId } = config(env);
  if (typeof providerHostnameId !== "string" || !providerHostnameId.trim()) {
    throw Object.assign(new Error("A valid provider hostname ID is required."), { status: 400, code: "INVALID_PROVIDER_HOSTNAME" });
  }
  try {
    await apiRequest(
      env,
      "/zones/" + zoneId + "/custom_hostnames/" + encodeURIComponent(providerHostnameId),
      { method: "DELETE" },
      fetcher
    );
    return { deleted: true, alreadyAbsent: false };
  } catch (error) {
    // A retry after Cloudflare deleted the hostname but before D1 cleanup is safe.
    if (error?.providerHttpStatus === 404) return { deleted: true, alreadyAbsent: true };
    throw error;
  }
}
