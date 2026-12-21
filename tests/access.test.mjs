import test from "node:test";
import assert from "node:assert/strict";
import { canEdit, getMembership } from "../src/access.js";

test("only owner, admin and editor can edit", () => {
  assert.equal(canEdit("owner"), true);
  assert.equal(canEdit("admin"), true);
  assert.equal(canEdit("editor"), true);
  assert.equal(canEdit("viewer"), false);
  assert.equal(canEdit("unknown"), false);
  assert.equal(canEdit(undefined), false);
});

test("membership lookup binds both requested tenant and authenticated user", async () => {
  let sql = "";
  let values = [];
  const db = {
    prepare(statement) {
      sql = statement;
      return { bind(...args) { values = args; return { first: async () => ({ role: "editor" }) }; } };
    }
  };
  const result = await getMembership(db, "tenant-requested", "verified-user");
  assert.equal(result.role, "editor");
  assert.match(sql, /m\.tenant_id = \?/);
  assert.match(sql, /m\.user_id = \?/);
  assert.match(sql, /t\.status = 'active'/);
  assert.match(sql, /u\.status = 'active'/);
  assert.deepEqual(values, ["tenant-requested", "verified-user"]);
});

test("platform operator lookup is independent of tenant membership", async () => {
  let sql = "";
  let values = [];
  const db = {
    prepare(statement) {
      sql = statement;
      return { bind(...args) { values = args; return { first: async () => ({ allowed: 1 }) }; } };
    }
  };
  const { isPlatformOperator } = await import("../src/access.js");
  assert.equal(await isPlatformOperator(db, "verified-user"), true);
  assert.match(sql, /platform_operators/);
  assert.match(sql, /p\.status = 'active'/);
  assert.match(sql, /u\.status = 'active'/);
  assert.deepEqual(values, ["verified-user"]);
});

test("disabled or missing platform operator is denied", async () => {
  const db = {
    prepare() {
      return { bind() { return { first: async () => null }; } };
    }
  };
  const { isPlatformOperator } = await import("../src/access.js");
  assert.equal(await isPlatformOperator(db, "ordinary-client"), false);
});
