# Authentication architecture decision

## Selected direction

Use **Better Auth** as the self-hosted authentication layer inside the EdSprout Cloudflare Worker, backed by the same Cloudflare D1 database.

Reasons:
- Better Auth documents first-class Cloudflare D1 support without a custom database adapter.
- Its Cloudflare guide documents Worker compatibility requirements and recommends using the `CF-Connecting-IP` header for client IP handling and rate limiting.
- It supports email/password sign-in, email verification and password reset flows.
- EdSprout retains control of user records, sessions, authentication policy and hosting.

## Integration constraints

- Pin a reviewed stable Better Auth version in package.json and commit the lockfile.
- Generate the authentication schema using the matching Better Auth CLI version. Do not hand-write or guess Better Auth's internal tables.
- Keep client workspace membership and roles in EdSprout-owned tables. Authentication proves who the user is; EdSprout's database decides which tenant and website that user may access.
- Do not enable public self-registration. Client accounts will be created through an EdSprout-controlled onboarding flow.
- Require verified email addresses before normal workspace access.
- Configure a transactional email provider for verification and password reset. Do not log or expose verification tokens.
- Store the Better Auth secret and email-provider credentials as Cloudflare Worker secrets, never in source control.
- Configure trusted origins and secure cookies for the final production domain.
- Preserve fail-closed behavior until the auth integration, D1 migrations and email delivery are configured and tested.

## Current state

This is an architecture decision, not a live integration. The current `src/identity.js` adapter remains a fail-closed placeholder until the dependency, generated schema, email delivery and Worker integration can be tested together. The existing EdSprout tenant membership checks remain the authorization boundary after identity is established.

## Official references

- Better Auth Cloudflare guide: https://better-auth.com/docs/guides/cloudflare
- Better Auth D1 support announcement: https://better-auth.com/blog/1-5
- Better Auth email verification and password reset: https://better-auth.com/docs/concepts/email
