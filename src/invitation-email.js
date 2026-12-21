function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, character => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[character]);
}

function invitationUrl(baseUrl, token) {
  let url;
  try {
    url = new URL("/invite/accept", baseUrl);
  } catch {
    throw new Error("A valid application base URL is required.");
  }
  if (url.protocol !== "https:" && url.hostname !== "localhost") {
    throw new Error("Invitation links must use HTTPS.");
  }
  url.searchParams.set("token", token);
  return url.toString();
}

/**
 * Sends a workspace invitation through Resend's HTTP API.
 * Configure RESEND_API_KEY, MAIL_FROM and APP_BASE_URL as Worker secrets/vars.
 * The raw token is used only to build the recipient link and is never logged.
 */
export async function sendInvitationEmail(env, invitation, workspaceName, fetchImpl = fetch) {
  if (!env?.RESEND_API_KEY || !env?.MAIL_FROM || !env?.APP_BASE_URL) {
    throw new Error("Invitation email delivery is not configured.");
  }
  if (!invitation || typeof invitation.token !== "string" ||
      !/^[a-f0-9]{64}$/.test(invitation.token) ||
      typeof invitation.email !== "string" || typeof workspaceName !== "string") {
    throw new TypeError("A valid invitation and workspace name are required.");
  }

  const link = invitationUrl(env.APP_BASE_URL, invitation.token);
  const safeWorkspace = escapeHtml(workspaceName);
  const safeRole = escapeHtml(invitation.role);
  const safeExpiry = escapeHtml(new Date(invitation.expiresAt).toLocaleDateString("en", {
    year: "numeric", month: "long", day: "numeric", timeZone: "UTC"
  }));
  const safeLink = escapeHtml(link);
  const textBody = [
    `You have been invited to join ${workspaceName} on EdSprout Website Studio.`,
    `Your workspace role is: ${invitation.role}.`,
    `Accept the invitation: ${link}`,
    `This invitation expires on ${safeExpiry}.`,
    "If you were not expecting this invitation, you can ignore this email."
  ].join("\n");

  const response = await fetchImpl("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${env.RESEND_API_KEY}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      from: env.MAIL_FROM,
      to: [invitation.email],
      subject: `Invitation to join ${workspaceName}`,
      text: textBody,
      html: `<div style="font-family:Arial,sans-serif;line-height:1.6;color:#26352c"><h2>You're invited</h2><p>You have been invited to join <strong>${safeWorkspace}</strong> on EdSprout Website Studio.</p><p>Your workspace role is <strong>${safeRole}</strong>.</p><p><a href="${safeLink}" style="display:inline-block;padding:12px 20px;background:#174d35;color:#fff;text-decoration:none;border-radius:6px">Accept invitation</a></p><p>This invitation expires on ${safeExpiry}.</p><p>If you were not expecting this invitation, you can ignore this email.</p></div>`
    })
  });

  let result;
  try {
    result = await response.json();
  } catch {
    throw new Error("The email provider returned an unreadable response.");
  }
  if (!response.ok || !result?.id) {
    throw new Error("Invitation email delivery failed.");
  }
  return { provider: "resend", messageId: result.id };
}
