import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
const script = await readFile(new URL("../public/studio.js", import.meta.url), "utf8");

test("sign-in screen provides password recovery without public registration", () => {
  assert.match(html, /id="forgot-password-form"/);
  assert.match(html, /id="reset-password-form"/);
  assert.match(html, /Forgot password\?/);
  assert.match(html, /New accounts are created by EdSprout/);
  assert.doesNotMatch(html, /id="sign-up-form"/);
});

test("password recovery uses Better Auth request and reset endpoints", () => {
  assert.match(script, /\/api\/auth\/request-password-reset/);
  assert.match(script, /\/api\/auth\/reset-password/);
  assert.match(script, /redirectTo:/);
  assert.match(script, /password\.length < 12/);
  assert.match(script, /password !== confirmation/);
  assert.match(script, /history\.replaceState/);
});

test("sign-in screen lets a client request a new verification email", () => {
  assert.match(html, /id="resend-verification"/);
  assert.match(html, /Resend verification email/);
  assert.match(script, /\/api\/auth\/send-verification-email/);
  assert.match(script, /callbackURL:/);
  assert.match(script, /Enter your email address above first/);
});
