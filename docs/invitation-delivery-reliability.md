# Invitation delivery reliability

## Why delivery needs a durable step

Invitation creation and email delivery are separate systems. A provider timeout can happen after the provider has accepted a message, so immediately revoking an invitation after an ambiguous timeout can invalidate a link that was already delivered. A single synchronous send attempt also makes temporary provider outages disruptive.

## Required production design

Before exposing invitation creation as an HTTP endpoint, move delivery to a durable outbox workflow:

1. In one D1 batch, create the hashed-token invitation, an outbox job and the audit event.
2. Store only the invitation ID and non-secret delivery metadata in the outbox. Never store the raw invitation token or full acceptance URL.
3. Deliver through a Cloudflare Queue or a scheduled outbox dispatcher. The dispatcher retrieves the invitation's token hash only for validation; the raw token must be available only through a protected one-time delivery design. Do not attempt to reconstruct the raw token from its hash.
4. Therefore, generate the raw token once and encrypt it for short-lived outbox delivery using a dedicated Worker secret, or use a separate one-time delivery payload with a strict expiry. Delete the encrypted payload after confirmed delivery or terminal expiry.
5. Track queued, sending, sent, retryable-failure and terminal-failure states, with bounded attempts and exponential backoff.
6. Use a stable provider idempotency key where supported. Treat provider timeouts as ambiguous, not proof of non-delivery.
7. Keep the invitation valid until its normal expiry or an authorized explicit revocation. Do not revoke solely because one email attempt failed.
8. Provide an owner/admin resend action that issues a fresh token and invalidates the previous pending token only through an explicit audited operation.
9. Expose only safe delivery status to workspace administrators. Never return token material, provider credentials or raw provider error bodies.

## Operational safeguards

- Apply per-user, per-workspace and per-recipient rate limits before public invitation routes are enabled.
- Enforce a maximum retry count and dead-letter handling.
- Avoid logging email addresses in routine delivery logs where an invitation ID is sufficient.
- Alert EdSprout operators about repeated provider failures without exposing tokens.
- Test duplicate queue delivery, provider timeout after acceptance, worker interruption, expired invitations and concurrent resend attempts.

## Current implementation status

The current server-side orchestration service performs a synchronous Resend call and attempts to revoke the invitation when delivery fails. This is useful scaffolding but is not the final production delivery design. It must not be exposed as a public route until replaced by durable delivery and the Better Auth identity integration is live.
