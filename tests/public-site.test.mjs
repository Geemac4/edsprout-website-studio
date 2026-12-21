import test from "node:test";
import assert from "node:assert/strict";
import { servePublicWebsite, servePublicReleaseMedia } from "../src/public-site.js";

function publicSiteEnv({ domain = true } = {}) {
  const queries = [];
  const snapshot = {
    site: { businessName: "Example Business", tagline: "Growing online", logoAssetId: "asset-1" },
    theme: { primary: "#123456" }
  };
  return {
    DB: {
      prepare(sql) {
        queries.push(sql);
        return { bind(...values) {
          return {
            first: async () => {
              if (sql.includes("FROM custom_domains")) return domain ? {
                id: "site-1", tenant_id: "tenant-1", name: "Example Business",
                status: "published", current_release_id: "release-1", snapshot_json: JSON.stringify(snapshot)
              } : null;
              if (sql.includes("FROM website_release_assets")) return values[1] === "asset-1" ? {
                storage_key: "tenant/tenant-1/website/site-1/private-asset",
                mime_type: "image/png"
              } : null;
              return null;
            }
          };
        }};
      }
    },
    queries,
    MEDIA: {
      get: async key => key === "tenant/tenant-1/website/site-1/private-asset"
        ? { body: new Blob([Uint8Array.from([1,2,3])]).stream() }
        : null
    }
  };
}

test("serves a public website only for an active custom hostname and active release", async () => {
  const env = publicSiteEnv();
  const response = await servePublicWebsite(new Request("https://www.example.test/"), env);
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type"), /text\/html/);
  const html = await response.text();
  assert.match(html, /Example Business/);
  assert.match(html, /__edsprout\/media\/release-1\/asset-1/);
  assert.doesNotMatch(html, /Draft preview/);
  assert.match(html, /Powered by EdSprout/);
});

test("does not serve an unregistered hostname", async () => {
  const response = await servePublicWebsite(new Request("https://unknown.example.test/"), publicSiteEnv({ domain: false }));
  assert.equal(response, null);
});

test("serves media only from releases that were published for the active website", async () => {
  const env = publicSiteEnv();
  const missing = await servePublicReleaseMedia(new Request("https://www.example.test/__edsprout/media/release-1/other"), env, "release-1", "other");
  assert.equal(missing.status, 404);
  const response = await servePublicReleaseMedia(new Request("https://www.example.test/__edsprout/media/release-1/asset-1"), env, "release-1", "asset-1");
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "public, max-age=31536000, immutable");
  assert.equal(response.headers.get("content-type"), "image/png");
  assert.ok(env.queries.some(sql => sql.includes("r.status IN")));
});


test("public hostname lookup excludes domains whose provider removal has started", async () => {
  const env = publicSiteEnv();
  await servePublicWebsite(new Request("https://www.example.test/"), env);
  const query = env.queries.find(sql => sql.includes("FROM custom_domains"));
  assert.match(query, /removal_requested_at IS NULL/);
  assert.match(query, /FROM website_subdomains/);
});
