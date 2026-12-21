import test from "node:test";
import assert from "node:assert/strict";
import { listMedia, uploadMedia, getMedia, deleteMedia } from "../src/media-api.js";

const tenantId = "tenant-a";
const websiteId = "site-a";
const identity = { userId: "user-a" };
const png = Uint8Array.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a,0x00]);

function fixture({ role = "owner", mediaConfigured = true, releaseReferenced = false } = {}) {
  const objects = new Map();
  const queries = [];
  const db = {
    prepare(sql) {
      return {
        bind(...values) {
          queries.push({ sql, values });
          return {
            first: async () => {
              if (sql.includes("SELECT m.role")) return { role };
              if (sql.includes("SELECT id FROM websites")) return { id: websiteId };
              if (sql.includes("SELECT id, storage_key, deleted_at")) return { id: "asset-a", storage_key: "tenant/tenant-a/website/site-a/asset-a", deleted_at: null };
              if (sql.includes("SELECT id, storage_key, mime_type")) return { id: "asset-a", storage_key: "tenant/tenant-a/website/site-a/asset-a", mime_type: "image/png", original_name: "photo.png" };
              if (sql.includes("SELECT 1 AS retained")) return releaseReferenced ? { retained: 1 } : null;
              return null;
            },
            all: async () => ({ results: [{ id: "asset-a", website_id: websiteId, original_name: "photo.png", mime_type: "image/png", byte_size: 9, created_at: "2026-12-21T00:00:00.000Z" }] })
          };
        }
      };
    },
    batch: async statements => statements.map(() => ({ success: true, meta: { changes: 1 } }))
  };
  const env = { DB: db };
  if (mediaConfigured) env.MEDIA = {
    put: async (key, value, options) => objects.set(key, { bytes: value, options }),
    get: async key => {
      const found = objects.get(key);
      return found ? { body: new Blob([found.bytes]).stream() } : null;
    },
    delete: async key => objects.delete(key)
  };
  return { env, objects, queries };
}

function uploadRequest(bytes = png, type = "image/png", name = "photo.png") {
  const form = new FormData();
  form.set("image", new Blob([bytes], { type }), name);
  return new Request("https://studio.example/api/upload", { method: "POST", body: form });
}

test("list returns only active assets scoped by tenant and website", async () => {
  const f = fixture();
  const response = await listMedia(new Request("https://studio.example"), f.env, identity, tenantId, websiteId);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).media[0].id, "asset-a");
  assert.ok(f.queries.some(q => q.sql.includes("tenant_id = ? AND website_id = ? AND deleted_at IS NULL") && q.values[0] === tenantId && q.values[1] === websiteId));
});

test("upload stores a verified image under a server-generated key and writes audit metadata", async () => {
  const f = fixture();
  const response = await uploadMedia(uploadRequest(), f.env, identity, tenantId, websiteId);
  assert.equal(response.status, 201);
  const body = await response.json();
  assert.equal(body.uploaded, true);
  assert.equal(f.objects.size, 1);
  const [key] = f.objects.keys();
  assert.ok(key.startsWith("tenant/tenant-a/website/site-a/"));
  assert.equal(key.split("/").length, 5);
  assert.match(key.split("/").at(-1), /^[0-9a-f-]{36}$/);
  assert.ok(f.queries.some(q => q.sql.includes("INSERT INTO media_assets")));
  assert.ok(f.queries.some(q => q.sql.includes("media.uploaded")));
});

test("upload rejects content whose bytes do not match the declared image type", async () => {
  const f = fixture();
  const response = await uploadMedia(uploadRequest(new TextEncoder().encode("<svg></svg>")), f.env, identity, tenantId, websiteId);
  assert.equal(response.status, 415);
  assert.equal(f.objects.size, 0);
});

test("viewers can list media but cannot upload or delete", async () => {
  const f = fixture({ role: "viewer" });
  const list = await listMedia(new Request("https://studio.example"), f.env, identity, tenantId, websiteId);
  const upload = await uploadMedia(uploadRequest(), f.env, identity, tenantId, websiteId);
  const remove = await deleteMedia(new Request("https://studio.example"), f.env, identity, tenantId, websiteId, "asset-a");
  assert.equal(list.status, 200);
  assert.equal(upload.status, 403);
  assert.equal(remove.status, 403);
});

test("upload fails closed until private object storage is configured", async () => {
  const f = fixture({ mediaConfigured: false });
  const response = await uploadMedia(uploadRequest(), f.env, identity, tenantId, websiteId);
  assert.equal(response.status, 503);
  assert.equal((await response.json()).error.code, "MEDIA_NOT_CONFIGURED");
});

test("preview streams the stored object with private no-store headers", async () => {
  const f = fixture();
  const key = "tenant/tenant-a/website/site-a/asset-a";
  f.objects.set(key, { bytes: png });
  const response = await getMedia(new Request("https://studio.example"), f.env, identity, tenantId, websiteId, "asset-a");
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  assert.equal(response.headers.get("x-content-type-options"), "nosniff");
  assert.equal(response.headers.get("content-type"), "image/png");
});

test("delete soft-deletes metadata, audits the action and removes the object", async () => {
  const f = fixture();
  const key = "tenant/tenant-a/website/site-a/asset-a";
  f.objects.set(key, { bytes: png });
  const response = await deleteMedia(new Request("https://studio.example"), f.env, identity, tenantId, websiteId, "asset-a");
  assert.equal(response.status, 200);
  assert.equal(f.objects.has(key), false);
  assert.ok(f.queries.some(q => q.sql.includes("UPDATE media_assets SET deleted_at")));
  assert.ok(f.queries.some(q => q.sql.includes("media.deleted")));
});


test("removing a library image retains its object when a saved release references it", async () => {
  const f = fixture({ releaseReferenced: true });
  const key = "tenant/tenant-a/website/site-a/asset-a";
  f.objects.set(key, { bytes: png });
  const response = await deleteMedia(new Request("https://studio.example"), f.env, identity, tenantId, websiteId, "asset-a");
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.retainedForPublishedReleases, true);
  assert.equal(f.objects.has(key), true);
});


test("rejects oversized multipart request bodies before parsing the form", async () => {
  const f = fixture();
  const oversizedBody = new Uint8Array(5 * 1024 * 1024 + 128 * 1024 + 1);
  const request = new Request("https://studio.example/api/upload", {
    method: "POST",
    headers: { "content-type": "multipart/form-data; boundary=not-really-a-boundary" },
    body: oversizedBody
  });
  const response = await uploadMedia(request, f.env, identity, tenantId, websiteId);
  assert.equal(response.status, 413);
  assert.equal((await response.json()).error.code, "MEDIA_TOO_LARGE");
  assert.equal(f.objects.size, 0);
});

test("rejects a single image larger than five megabytes", async () => {
  const f = fixture();
  const oversizedImage = new Uint8Array(5 * 1024 * 1024 + 1);
  const response = await uploadMedia(uploadRequest(oversizedImage), f.env, identity, tenantId, websiteId);
  assert.equal(response.status, 413);
  assert.equal((await response.json()).error.code, "INVALID_MEDIA_SIZE");
  assert.equal(f.objects.size, 0);
});
