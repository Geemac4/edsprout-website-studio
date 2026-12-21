import test from "node:test";
import assert from "node:assert/strict";
import { sendInvitationEmail } from "../src/invitation-email.js";

const env = {
  RESEND_API_KEY: "test-api-key",
  MAIL_FROM: "EdSprout <studio@example.com>",
  APP_BASE_URL: "https://studio.example.com"
};
const invitation = {
  token: "a".repeat(64),
  email: "client@example.com",
  role: "editor",
  expiresAt: "2026-12-28T12:00:00.000Z"
};

test("sends an invitation with HTTPS acceptance link and does not expose token in result", async () => {
  let request;
  const result = await sendInvitationEmail(env, invitation, "Client Workspace", async (url, options) => {
    request = { url, options, body: JSON.parse(options.body) };
    return { ok: true, json: async () => ({ id: "email-message-1" }) };
  });
  assert.deepEqual(result, { provider: "resend", messageId: "email-message-1" });
  assert.equal(request.url, "https://api.resend.com/emails");
  assert.equal(request.options.headers.Authorization, "Bearer test-api-key");
  assert.deepEqual(request.body.to, ["client@example.com"]);
  assert.match(request.body.html, /https:\/\/studio\.example\.com\/invite\/accept\?token=/);
  assert.match(request.body.text, /Accept the invitation:/);
});

test("escapes untrusted workspace names in HTML", async () => {
  let body;
  await sendInvitationEmail(env, invitation, "<img src=x onerror=alert(1)>", async (_url, options) => {
    body = JSON.parse(options.body);
    return { ok: true, json: async () => ({ id: "email-message-2" }) };
  });
  assert.ok(body.html.includes("&lt;img src=x onerror=alert(1)&gt;"));
  assert.equal(body.html.includes("<img src=x"), false);
});

test("refuses missing configuration and non-HTTPS public links", async () => {
  await assert.rejects(() => sendInvitationEmail({}, invitation, "Workspace"), /not configured/);
  await assert.rejects(
    () => sendInvitationEmail({ ...env, APP_BASE_URL: "http://studio.example.com" }, invitation, "Workspace"),
    /HTTPS/
  );
});

test("provider errors are surfaced without exposing provider payload or token", async () => {
  await assert.rejects(
    () => sendInvitationEmail(env, invitation, "Workspace", async () => ({
      ok: false, json: async () => ({ message: "private provider detail" })
    })),
    error => error.message === "Invitation email delivery failed."
  );
});

test("rejects malformed invitation token before making a network request", async () => {
  let called = false;
  await assert.rejects(
    () => sendInvitationEmail(env, { ...invitation, token: "bad" }, "Workspace", async () => {
      called = true;
    }),
    /valid invitation/
  );
  assert.equal(called, false);
});
