import test from "node:test";
import assert from "node:assert/strict";
import { buildReleaseSnapshot, prepareWebsiteRelease, collectReleaseAssetIds, activateWebsiteRelease } from "../src/publishing.js";

const rows = [
  { content_key: "site", content_json: JSON.stringify({ businessName: "Example", tagline: "Welcome" }) },
  { content_key: "theme", content_json: JSON.stringify({ primary: "#123456" }) }
];

test("builds a stable snapshot from validated content", () => {
  assert.deepEqual(JSON.parse(buildReleaseSnapshot(rows)), {
    site: { businessName: "Example", tagline: "Welcome" },
    theme: { primary: "#123456" }
  });
});

test("rejects invalid or empty website content", () => {
  assert.throws(() => buildReleaseSnapshot([]), error => error.code === "EMPTY_WEBSITE");
  assert.throws(() => buildReleaseSnapshot([{ content_key: "theme", content_json: '{"primary":"red"}' }]), error => error.code === "INVALID_CONTENT");
});

test("prepares a numbered immutable release snapshot and audit entry", async () => {
  const calls = [];
  const db = {
    prepare(sql) {
      return { bind(...args) {
        return {
          first: async () => {
            if (sql.includes("SELECT id, status, content_version")) return { id: "site-a", status: "draft", content_version: 4, current_release_id: null };
            if (sql.includes("SELECT release_number FROM website_releases WHERE id = ?")) return { release_number: 3 };
            return null;
          },
          all: async () => ({ results: rows }),
          sql, args
        };
      }};
    },
    async batch(statements) {
      calls.push(statements);
      return [{ success: true, meta: { changes: 1 } }, { success: true, meta: { changes: 1 } }];
    }
  };
  const result = await prepareWebsiteRelease(db, {
    tenantId: "tenant-a", websiteId: "site-a", userId: "user-a", expectedVersion: 4
  });
  assert.equal(result.releaseNumber, 3);
  assert.equal(result.contentVersion, 4);
  assert.equal(result.status, "prepared");
  assert.equal(calls.length, 1);
  assert.match(calls[0][0].sql, /INSERT INTO website_releases/);
  assert.match(calls[0][0].sql, /COALESCE\(\(SELECT MAX\(release_number\)/);
  assert.equal(calls[0][0].args.includes(3), false);
  assert.match(calls[0][1].sql, /release\.prepared/);
});

test("rejects stale versions before creating a release", async () => {
  const db = { prepare(sql) { return { bind() { return { first: async () => sql.includes("SELECT id, status, content_version") ? { id: "site-a", content_version: 5 } : null }; } }; }, batch: async () => { throw new Error("must not write"); } };
  await assert.rejects(
    prepareWebsiteRelease(db, { tenantId: "t", websiteId: "w", userId: "u", expectedVersion: 4 }),
    error => error.code === "VERSION_CONFLICT"
  );
});


test("collects unique image references from the immutable website content", () => {
  assert.deepEqual(collectReleaseAssetIds({
    site: { logoAssetId: "logo-1", heroAssetId: "hero-1", galleryAssetIds: ["gallery-1", "logo-1"] },
    products: [{ imageAssetId: "product-1" }, { imageAssetId: "product-1" }]
  }), ["logo-1", "hero-1", "gallery-1", "product-1"]);
  assert.throws(() => collectReleaseAssetIds({ site: { logoAssetId: "../private" } }), error => error.code === "INVALID_RELEASE_ASSET");
});

test("preparing a release captures its referenced images in an immutable manifest", async () => {
  const calls = [];
  const assetRows = [{ id: "asset-1" }];
  const imageRows = [{ content_key: "site", content_json: JSON.stringify({ businessName: "Example", logoAssetId: "asset-1" }) }];
  const db = {
    prepare(sql) {
      return { bind(...args) {
        return {
          first: async () => {
            if (sql.includes("SELECT id, status, content_version")) return { id: "site-a", status: "draft", content_version: 4 };
            if (sql.includes("SELECT release_number FROM website_releases WHERE id = ?")) return { release_number: 1 };
            return null;
          },
          all: async () => sql.includes("FROM media_assets") ? { results: assetRows } : { results: imageRows },
          sql, args
        };
      }};
    },
    async batch(statements) {
      calls.push(statements);
      return statements.map(() => ({ success: true, meta: { changes: 1 } }));
    }
  };
  const result = await prepareWebsiteRelease(db, { tenantId: "tenant-a", websiteId: "site-a", userId: "user-a", expectedVersion: 4 });
  assert.equal(result.assetCount, 1);
  assert.equal(calls[0].length, 3);
  assert.match(calls[0][1].sql, /INSERT INTO website_release_assets/);
});

test("activates a prepared release only after its manifest, image objects and render pass checks", async () => {
  const snapshot = { site: { businessName: "Example" } };
  const db = {
    prepare(sql) {
      return { bind() {
        return {
          first: async () => sql.includes("SELECT r.id, r.release_number")
            ? { id: "release-1", release_number: 1, content_version: 3, snapshot_json: JSON.stringify(snapshot), status: "prepared", current_release_id: null, name: "Example" }
            : null,
          all: async () => ({ results: [] })
        };
      }};
    },
    batch: async statements => statements.map(() => ({ success: true, meta: { changes: 1 } }))
  };
  const result = await activateWebsiteRelease(db, null, { tenantId: "tenant-a", websiteId: "site-a", releaseId: "release-1", userId: "user-a" });
  assert.equal(result.status, "active");
  assert.equal(result.releaseNumber, 1);
});

test("does not activate a release when a referenced image is missing from storage", async () => {
  const snapshot = { site: { businessName: "Example", logoAssetId: "asset-1" } };
  const db = {
    prepare(sql) {
      return { bind() {
        return {
          first: async () => sql.includes("SELECT r.id, r.release_number")
            ? { id: "release-1", release_number: 1, content_version: 3, snapshot_json: JSON.stringify(snapshot), status: "prepared", current_release_id: null, name: "Example" }
            : null,
          all: async () => ({ results: [{ asset_id: "asset-1", storage_key: "private/key" }] })
        };
      }};
    },
    batch: async () => { throw new Error("Activation must not run"); }
  };
  await assert.rejects(
    activateWebsiteRelease(db, { head: async () => null }, { tenantId: "tenant-a", websiteId: "site-a", releaseId: "release-1", userId: "user-a" }),
    error => error.code === "RELEASE_ASSET_MISSING"
  );
});


test("restores a superseded release and records a restore audit event", async () => {
  let batchStatements = [];
  const db = {
    prepare(sql) {
      return { bind(...args) {
        return {
          first: async () => sql.includes("SELECT r.id, r.release_number")
            ? { id: "release-old", release_number: 1, content_version: 2, snapshot_json: JSON.stringify({ site: { businessName: "Older version" } }), status: "superseded", current_release_id: "release-new", name: "Example" }
            : null,
          all: async () => ({ results: [] }),
          sql, args
        };
      }};
    },
    batch: async statements => {
      batchStatements = statements;
      return statements.map(() => ({ success: true, meta: { changes: 1 } }));
    }
  };
  const result = await activateWebsiteRelease(db, null, { tenantId: "tenant-a", websiteId: "site-a", releaseId: "release-old", userId: "user-a" });
  assert.equal(result.restored, true);
  assert.ok(batchStatements[0].sql.includes("status IN ('prepared','superseded')"));
  assert.equal(batchStatements[3].args[3], "release.restored");
});
