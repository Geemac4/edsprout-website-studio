import test from "node:test";
import assert from "node:assert/strict";
import {
  buildPlatformSubdomainHostname, getPlatformSubdomainConfig,
  getWebsiteSubdomain, setWebsiteSubdomain, removeWebsiteSubdomain
} from "../src/subdomains.js";

const env = {
  PLATFORM_SUBDOMAIN_BASE: "sites.edsprout.test",
  PLATFORM_SUBDOMAIN_READY: "true"
};

test("builds a normalized client address under the configured EdSprout base domain", () => {
  assert.deepEqual(buildPlatformSubdomainHostname("My-Business", env.PLATFORM_SUBDOMAIN_BASE), {
    slug: "my-business",
    hostname: "my-business.sites.edsprout.test"
  });
});

test("rejects invalid and reserved subdomain labels", () => {
  for (const slug of ["-bad", "bad-", "two@words", "www", "api", "a".repeat(64)]) {
    assert.throws(() => buildPlatformSubdomainHostname(slug, env.PLATFORM_SUBDOMAIN_BASE));
  }
});

test("does not enable customer subdomains before the wildcard host is ready", () => {
  assert.deepEqual(getPlatformSubdomainConfig({ PLATFORM_SUBDOMAIN_BASE: "sites.edsprout.test" }), {
    baseDomain: "sites.edsprout.test",
    available: false
  });
  assert.equal(getPlatformSubdomainConfig({ PLATFORM_SUBDOMAIN_BASE: "not a domain", PLATFORM_SUBDOMAIN_READY: "true" }).available, false);
});

test("returns the current website address without exposing unrelated workspace data", async () => {
  const db = {
    prepare(sql) {
      assert.match(sql, /website_subdomains/);
      return { bind(...values) { return { first: async () => ({
        id: "sub-a", slug: "my-business", hostname: "my-business.sites.edsprout.test",
        status: "active", created_at: "2026-12-21", updated_at: "2026-12-21"
      }) }; }};
    }
  };
  const result = await getWebsiteSubdomain(db, "tenant-a", "site-a", env);
  assert.equal(result.available, true);
  assert.equal(result.subdomain.url, "https://my-business.sites.edsprout.test");
});

test("creates a website subdomain and records an audit event in one batch", async () => {
  let statements;
  const db = {
    prepare(sql) {
      return { bind(...args) {
        return {
          sql, args,
          first: async () => null
        };
      }};
    },
    batch: async value => {
      statements = value;
      return value.map(() => ({ success: true, meta: { changes: 1 } }));
    }
  };
  const result = await setWebsiteSubdomain(db, env, {
    tenantId: "tenant-a", websiteId: "site-a", userId: "owner-a", slug: "My Business"
  });
  assert.equal(result.subdomain.hostname, "my-business.sites.edsprout.test");
  assert.equal(statements.length, 2);
  assert.match(statements[0].sql, /INSERT INTO website_subdomains/);
  assert.ok(statements[1].args.includes("subdomain.created"));
});

test("rejects a claimed subdomain without changing another website", async () => {
  const db = {
    prepare(sql) {
      return { bind() { return { first: async () => null, sql }; }};
    },
    batch: async () => { throw new Error("UNIQUE constraint failed: website_subdomains.hostname"); }
  };
  const result = await setWebsiteSubdomain(db, env, {
    tenantId: "tenant-b", websiteId: "site-b", userId: "owner-b", slug: "my-business"
  });
  assert.equal(result.response.status, 409);
  assert.equal((await result.response.json()).error.code, "SUBDOMAIN_ALREADY_CLAIMED");
});

test("does not create an address before EdSprout wildcard hosting is enabled", async () => {
  const result = await setWebsiteSubdomain({ prepare() { throw new Error("must not write"); } }, {
    PLATFORM_SUBDOMAIN_BASE: "sites.edsprout.test"
  }, { tenantId: "tenant-a", websiteId: "site-a", userId: "owner-a", slug: "business" });
  assert.equal(result.response.status, 503);
});

test("removes the address and writes an audit event", async () => {
  let statements;
  const db = {
    prepare(sql) {
      return { bind(...args) { return { sql, args, first: async () => ({
        id: "sub-a", hostname: "my-business.sites.edsprout.test"
      }) }; }};
    },
    batch: async value => {
      statements = value;
      return value.map(() => ({ success: true, meta: { changes: 1 } }));
    }
  };
  const result = await removeWebsiteSubdomain(db, {
    tenantId: "tenant-a", websiteId: "site-a", subdomainId: "sub-a", userId: "owner-a"
  });
  assert.equal(result.removed, true);
  assert.match(statements[1].sql, /DELETE FROM website_subdomains/);
});
