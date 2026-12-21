import test from "node:test";
import assert from "node:assert/strict";
import {
  addWebsiteDomain, listWebsiteDomains, lookupTxtRecords,
  verifyWebsiteDomain, removeUnverifiedWebsiteDomain
} from "../src/domain-api.js";

async function sha256(value) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(bytes)].map(item => item.toString(16).padStart(2, "0")).join("");
}

test("adds a normalized domain and returns a one-time DNS TXT instruction", async () => {
  let statements;
  const db = {
    prepare(sql) {
      return { bind(...args) {
        return {
          first: async () => ({ total: 0 }),
          sql, args
        };
      }};
    },
    batch: async value => {
      statements = value;
      return value.map((_, index) => ({ success: true, meta: { changes: index === 0 ? 1 : 1 } }));
    }
  };
  const result = await addWebsiteDomain(db, {
    tenantId: "tenant-a", websiteId: "site-a", userId: "owner-a",
    hostname: " WWW.Example.com. "
  });
  assert.equal(result.domain.hostname, "www.example.com");
  assert.equal(result.domain.status, "pending_verification");
  assert.deepEqual(result.dnsRecord, {
    type: "TXT",
    name: "_edsprout-verify.www.example.com",
    value: result.dnsRecord.value
  });
  assert.match(result.dnsRecord.value, /^edsprout-domain-verification=[a-f0-9]{64}$/);
  assert.equal(statements.length, 2);
  assert.doesNotMatch(JSON.stringify(statements.map(x => x.args)), new RegExp(result.dnsRecord.value.split("=")[1]));
});

test("rejects invalid hostnames before writing a domain", async () => {
  const result = await addWebsiteDomain({ prepare() { throw new Error("must not write"); } }, {
    tenantId: "tenant-a", websiteId: "site-a", userId: "owner-a", hostname: "https://example.com"
  });
  assert.equal(result.response.status, 400);
});

test("parses TXT answers returned by the DNS-over-HTTPS resolver", async () => {
  const records = await lookupTxtRecords("_edsprout-verify.example.com", async url => {
    assert.match(String(url), /type=TXT/);
    return new Response(JSON.stringify({
      Status: 0,
      Answer: [{ type: 16, data: '"edsprout-domain-verification=abc123"' }]
    }), { headers: { "content-type": "application/json" } });
  });
  assert.deepEqual(records, ["edsprout-domain-verification=abc123"]);
});

test("joins segmented TXT strings returned by DNS providers", async () => {
  const records = await lookupTxtRecords("_edsprout-verify.example.com", async () =>
    new Response(JSON.stringify({
      Status: 0,
      Answer: [{ type: 16, data: '"edsprout-domain-" "verification=token"' }]
    }))
  );
  assert.deepEqual(records, ["edsprout-domain-verification=token"]);
});

test("verifies the exact DNS token and advances only to pending provider setup", async () => {
  const token = "b".repeat(64);
  const tokenHash = await sha256(token);
  let batchStatements;
  const db = {
    prepare(sql) {
      return { bind(...args) {
        return {
          first: async () => sql.includes("verification_token_hash")
            ? { id: "domain-a", hostname: "www.example.com", status: "pending_verification", verification_token_hash: tokenHash, verification_expires_at: new Date(Date.now() + 3600000).toISOString() }
            : null,
          sql, args
        };
      }};
    },
    batch: async statements => {
      batchStatements = statements;
      return statements.map(() => ({ success: true, meta: { changes: 1 } }));
    }
  };
  const result = await verifyWebsiteDomain(db, {
    tenantId: "tenant-a", websiteId: "site-a", domainId: "domain-a", userId: "owner-a"
  }, async () => new Response(JSON.stringify({
    Status: 0,
    Answer: [{ type: 16, data: '"edsprout-domain-verification=' + token + '"' }]
  })));
  assert.equal(result.domain.status, "pending_provider");
  assert.equal(result.domain.providerSetupRequired, true);
  assert.match(batchStatements[0].sql, /status = 'pending_provider'/);
});

test("does not advance when the DNS TXT value is wrong", async () => {
  const db = {
    prepare(sql) {
      return { bind() { return { first: async () => ({
        id: "domain-a", hostname: "www.example.com", status: "pending_verification",
        verification_token_hash: await sha256("c".repeat(64)), verification_expires_at: new Date(Date.now() + 3600000).toISOString()
      }) }; }};
    },
    batch: async () => { throw new Error("must not update"); }
  };
  const result = await verifyWebsiteDomain(db, {
    tenantId: "tenant-a", websiteId: "site-a", domainId: "domain-a", userId: "owner-a"
  }, async () => new Response(JSON.stringify({
    Status: 0, Answer: [{ type: 16, data: '"edsprout-domain-verification=' + "d".repeat(64) + '"' }]
  })));
  assert.equal(result.response.status, 409);
});

test("expired DNS challenges cannot be verified", async () => {
  const db = {
    prepare() {
      return { bind() { return { first: async () => ({
        id: "domain-expired", hostname: "www.example.com", status: "pending_verification",
        verification_token_hash: await sha256("e".repeat(64)),
        verification_expires_at: new Date(Date.now() - 1000).toISOString()
      }) }; }};
    },
    batch: async () => { throw new Error("expired challenge must not update"); }
  };
  const result = await verifyWebsiteDomain(db, {
    tenantId: "tenant-a", websiteId: "site-a", domainId: "domain-expired", userId: "owner-a"
  });
  assert.equal(result.response.status, 410);
});

test("domain listing never returns verification hashes or TXT tokens", async () => {
  const db = {
    prepare() {
      return { bind() { return { all: async () => ({ results: [{
        id: "domain-a", hostname: "www.example.com", status: "pending_verification",
        certificate_status: "pending", is_primary: 0, created_at: "2026-12-21T00:00:00.000Z",
        verified_at: null, activated_at: null, verification_token_hash: "secret-hash"
      }] }) }; }};
    }
  };
  const domains = await listWebsiteDomains(db, "tenant-a", "site-a");
  assert.equal(domains.length, 1);
  assert.equal("verification_token_hash" in domains[0], false);
  assert.equal("dnsRecord" in domains[0], false);
});

test("only unverified domains can be removed before provider cleanup exists", async () => {
  const db = {
    prepare() {
      return { bind() { return {}; } };
    },
    batch: async statements => statements.map(() => ({ success: true, meta: { changes: 1 } }))
  };
  const result = await removeUnverifiedWebsiteDomain(db, {
    tenantId: "tenant-a", websiteId: "site-a", domainId: "domain-a", userId: "owner-a"
  });
  assert.equal(result.removed, true);
});
