import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
const script = await readFile(new URL("../public/studio.js", import.meta.url), "utf8");
const styles = await readFile(new URL("../public/studio.css", import.meta.url), "utf8");

test("website editor includes a domain entry form and DNS instruction area", () => {
  assert.match(html, /id="domain-add-form"/);
  assert.match(html, /id="domain-hostname"/);
  assert.match(html, /id="domain-instructions"/);
  assert.match(html, /id="domain-list"/);
  assert.match(html, /id="domain-status"/);
  assert.match(html, /id="platform-subdomain"/);
  assert.match(html, /id="subdomain-form"/);
  assert.match(html, /id="subdomain-slug"/);
});

test("domain dashboard uses authenticated tenant-scoped routes and owner/admin controls", () => {
  assert.match(script, /\/domains/);
  assert.match(script, /canManageDomains = \["owner", "admin"\]/);
  assert.match(script, /\/verify/);
  assert.match(script, /method: "DELETE"/);
  assert.match(script, /Retry removal/);
  assert.match(script, /domain\.removalPending/);
  assert.match(script, /showDomainInstructions\(data\.dnsRecord\)/);
  assert.match(script, /providerProvisioned \? "refresh" : "provision"/);
  assert.match(script, /providerValidationRecords/);
  assert.match(script, /providerOwnershipVerification/);
  assert.match(script, /loadWebsiteSubdomain/);
  assert.match(script, /subdomainPath\(\)/);
});

test("domain instructions and list have responsive mobile styling", () => {
  assert.match(styles, /\.domain-instructions/);
  assert.match(styles, /\.domain-item/);
  assert.match(styles, /@media\(max-width:640px\)/);
});
