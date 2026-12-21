import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
const script = await readFile(new URL("../public/studio.js", import.meta.url), "utf8");

test("staff onboarding form collects client and first website details", () => {
  assert.match(html, /id="platform-onboarding"/);
  assert.match(html, /name="displayName"/);
  assert.match(html, /name="email" type="email"/);
  assert.match(html, /name="workspaceSlug"/);
  assert.match(html, /name="websiteSlug"/);
  assert.match(html, /id="client-onboarding-submit"/);
});

test("staff onboarding UI only reveals controls after platform API authorization", () => {
  assert.match(script, /fetch\("\/api\/platform\/workspaces"/);
  assert.match(script, /if \(response\.ok\) panel\.hidden = false/);
  assert.match(script, /fetch\("\/api\/platform\/clients"/);
  assert.match(script, /verification email request was accepted/);
});
