const HOST_LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

export function normalizeHostname(input) {
  if (typeof input !== "string") throw new TypeError("Enter a valid domain name.");
  const value = input.trim();
  if (!value || value.length > 253 || /[\s/@?#\\]/.test(value) || value.includes("://")) {
    throw new TypeError("Enter a domain name only, without a URL path or protocol.");
  }

  let hostname;
  try {
    const parsed = new URL(`https://${value.replace(/\.$/, "")}`);
    if (parsed.username || parsed.password || parsed.port || parsed.pathname !== "/" ||
        parsed.search || parsed.hash) {
      throw new Error("Invalid hostname");
    }
    hostname = parsed.hostname.toLowerCase();
  } catch {
    throw new TypeError("Enter a valid domain name, such as www.example.com.");
  }

  if (hostname.length > 253 || hostname === "localhost" ||
      /^\d{1,3}(?:\.\d{1,3}){3}$/.test(hostname) ||
      hostname.includes(":")) {
    throw new TypeError("Use a public domain name, not a local or IP address.");
  }

  const labels = hostname.split(".");
  if (labels.length < 2 || labels.some(label => !HOST_LABEL.test(label))) {
    throw new TypeError("Enter a valid public domain name, such as www.example.com.");
  }

  return hostname;
}

export function buildDnsVerificationRecord(hostname, token) {
  const normalized = normalizeHostname(hostname);
  if (typeof token !== "string" || !/^[a-f0-9]{64}$/.test(token)) {
    throw new TypeError("A valid verification token is required.");
  }
  return {
    type: "TXT",
    name: `_edsprout-verify.${normalized}`,
    value: `edsprout-domain-verification=${token}`
  };
}
