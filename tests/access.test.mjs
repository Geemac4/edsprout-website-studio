import test from "node:test";
import assert from "node:assert/strict";
import { canEdit } from "../src/access.js";

test("only owner, admin and editor can edit", () => {
  assert.equal(canEdit("owner"), true);
  assert.equal(canEdit("admin"), true);
  assert.equal(canEdit("editor"), true);
  assert.equal(canEdit("viewer"), false);
  assert.equal(canEdit("unknown"), false);
  assert.equal(canEdit(undefined), false);
});
