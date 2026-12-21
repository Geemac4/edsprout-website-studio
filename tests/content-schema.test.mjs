import test from "node:test";
import assert from "node:assert/strict";
import { validateContentItems } from "../src/content-schema.js";

const item = (key, value) => ({ key, value: JSON.stringify(value) });

test("accepts a basic website content bundle", () => {
  assert.equal(validateContentItems([
    item("site", { businessName: "Butter & Gold", phone: "08000000000" }),
    item("pages", [{ id: "home", title: "Home", slug: "home", body: "Welcome" }]),
    item("products", [{ id: "cake-1", name: "Vanilla Cake", price: 25000 }]),
    item("theme", { primary: "#174D3E", background: "#FFFFFF" })
  ]), null);
});

test("rejects malformed JSON and duplicate keys", () => {
  assert.match(validateContentItems([{ key: "site", value: "{" }]), /valid JSON/);
  assert.match(validateContentItems([{ key: "site", value: "{}" }, { key: "site", value: "{}" }]), /only once/);
});

test("rejects invalid page slugs and duplicate page identifiers", () => {
  assert.match(validateContentItems([item("pages", [{ id: "a", title: "One", slug: "../one", body: "" }])]), /Each page needs/);
  assert.match(validateContentItems([item("pages", [
    { id: "same", title: "One", slug: "one", body: "" },
    { id: "same", title: "Two", slug: "two", body: "" }
  ])]), /unique/);
});

test("rejects invalid products and unsafe theme values", () => {
  assert.match(validateContentItems([item("products", [{ id: "p1", name: "Cake", price: -1 }])]), /valid optional/);
  assert.match(validateContentItems([item("theme", { primary: "red" })]), /six-digit hex/);
});

test("keeps a bounded content payload", () => {
  assert.match(validateContentItems([item("pages", Array.from({ length: 31 }, (_, i) => ({
    id: String(i), title: "Page", slug: "page-" + i, body: ""
  })))]), /up to 30/);
});

test("accepts media asset references for site branding, gallery and products", () => {
  const problem = validateContentItems([
    { key: "site", value: JSON.stringify({ businessName: "Example", logoAssetId: "logo-1", heroAssetId: "hero-1", galleryAssetIds: ["gallery-1"] }) },
    { key: "products", value: JSON.stringify([{ id: "p1", name: "Bread", imageAssetId: "product-1" }]) }
  ]);
  assert.equal(problem, null);
});

test("rejects oversized media reference galleries", () => {
  const problem = validateContentItems([
    { key: "site", value: JSON.stringify({ galleryAssetIds: Array.from({ length: 31 }, (_, index) => String(index)) }) }
  ]);
  assert.match(problem, /Gallery images/);
});
