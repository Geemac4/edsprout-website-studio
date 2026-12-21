import test from "node:test";
import assert from "node:assert/strict";
import { buildReleaseSnapshot, prepareWebsiteRelease } from "../src/publishing.js";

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
            if (sql.includes("COALESCE(MAX(release_number)")) return { latest: 2 };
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
  assert.match(calls[0][1].sql, /release\.prepared/);
});

test("rejects stale versions before creating a release", async () => {
  const db = { prepare(sql) { return { bind() { return { first: async () => sql.includes("SELECT id, status, content_version") ? { id: "site-a", content_version: 5 } : null }; } }; }, batch: async () => { throw new Error("must not write"); } };
  await assert.rejects(
    prepareWebsiteRelease(db, { tenantId: "t", websiteId: "w", userId: "u", expectedVersion: 4 }),
    error => error.code === "VERSION_CONFLICT"
  );
});
