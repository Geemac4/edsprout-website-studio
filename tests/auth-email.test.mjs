import test from "node:test";
import assert from "node:assert/strict";
import { sendAuthEmail, buildAuthEmail } from "../src/auth-email.js";

const env = {
  RESEND_API_KEY: "test-resend-key",
  MAIL_FROM: "EdSprout Studio <studio@example.test>",
  APP_BASE_URL: "https://studio.example.test"
};

test("transactional email requires provider configuration", async () => {
  await assert.rejects(
    () => sendAuthEmail({}, {
      to: "client@example.test",
      subject: "Test",
      text: "Hello",
      html: "<p>Hello</p>"
    }),
    /not configured/
  );
});

test("sends auth email through Resend without exposing credentials", async () => {
  let request;
  const result = await sendAuthEmail(env, {
    to: "client@example.test",
    subject: "Verify your account",
    text: "Open your link",
    html: "<p>Open your link</p>"
  }, async (url, options) => {
    request = { url, options };
    return new Response(JSON.stringify({ id: "email-message-1" }), { status: 200 });
  });
  assert.deepEqual(result, { provider: "resend", messageId: "email-message-1" });
  assert.equal(request.url, "https://api.resend.com/emails");
  assert.equal(request.options.headers.Authorization, "Bearer test-resend-key");
  assert.deepEqual(JSON.parse(request.options.body).to, ["client@example.test"]);
});

test("provider errors do not leak response details", async () => {
  await assert.rejects(
    () => sendAuthEmail(env, {
      to: "client@example.test",
      subject: "Test",
      text: "Hello",
      html: "<p>Hello</p>"
    }, async () => new Response(JSON.stringify({ message: "secret provider detail" }), { status: 500 })),
    error => error.message === "Transactional email delivery failed." &&
      !error.message.includes("secret provider detail")
  );
});

test("auth email templates escape untrusted recipient names and links", () => {
  const email = buildAuthEmail({
    recipientName: "<img src=x onerror=alert(1)>",
    actionUrl: "https://studio.example.test/verify?token=abc&next=home",
    purpose: "verification"
  });
  assert.ok(!email.html.includes("<img src=x"));
  assert.ok(email.html.includes("&lt;img"));
  assert.ok(email.html.includes("&amp;next=home"));
  assert.match(email.subject, /Verify/);
});
