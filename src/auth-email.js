function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, character => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[character]);
}

function validEmail(value) {
  return typeof value === "string" &&
    value.length <= 254 &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

export async function sendAuthEmail(env, message, fetchImpl = fetch) {
  if (!env?.RESEND_API_KEY || !env?.MAIL_FROM || !env?.APP_BASE_URL) {
    throw new Error("Transactional email delivery is not configured.");
  }
  if (!message || !validEmail(message.to) ||
      typeof message.subject !== "string" || !message.subject.trim() || message.subject.length > 200 ||
      typeof message.text !== "string" || typeof message.html !== "string") {
    throw new TypeError("A valid transactional email message is required.");
  }

  const response = await fetchImpl("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${env.RESEND_API_KEY}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      from: env.MAIL_FROM,
      to: [message.to],
      subject: message.subject,
      text: message.text,
      html: message.html
    })
  });

  let result;
  try {
    result = await response.json();
  } catch {
    throw new Error("The email provider returned an unreadable response.");
  }
  if (!response.ok || !result?.id) {
    throw new Error("Transactional email delivery failed.");
  }
  return { provider: "resend", messageId: result.id };
}

export function buildAuthEmail({ recipientName, actionUrl, purpose }) {
  const safeName = escapeHtml(recipientName || "there");
  const safeUrl = escapeHtml(actionUrl);
  const isVerification = purpose === "verification";
  const subject = isVerification
    ? "Verify your EdSprout Studio email"
    : "Reset your EdSprout Studio password";
  const action = isVerification ? "Verify email address" : "Reset password";
  const explanation = isVerification
    ? "Confirm your email address to activate your EdSprout Studio sign-in."
    : "Use the secure link below to choose a new password for your EdSprout Studio account.";
  return {
    subject,
    text: `Hello ${recipientName || "there"},\n\n${explanation}\n\n${action}: ${actionUrl}\n\nIf you did not request this, you can ignore this email.`,
    html: `<div style="font-family:Arial,sans-serif;line-height:1.6;color:#26352c"><h2>EdSprout Website Studio</h2><p>Hello ${safeName},</p><p>${explanation}</p><p><a href="${safeUrl}" style="display:inline-block;padding:12px 20px;background:#174d35;color:#fff;text-decoration:none;border-radius:6px">${action}</a></p><p>If you did not request this, you can ignore this email.</p></div>`
  };
}
