# First EdSprout platform-operator bootstrap

## Purpose

Create the first trusted EdSprout staff account without enabling public registration or exposing a bootstrap endpoint. This is a deployment-time operation, not a client-facing feature.

## Important separation

The first operator needs two independent records:

1. A Better Auth login identity in `auth_users`, with the restricted `admin` role.
2. An EdSprout application principal in `users`, linked by `users.identity_subject = auth_users.id`, plus an active row in `platform_operators`.

The Better Auth role is restricted by `src/auth-permissions.js` to the `user.create` permission. The EdSprout `platform_operators` row is the separate global authorization gate. Do not create a customer workspace or tenant membership for the operator unless the operator is also intentionally a customer.

## Preconditions

Do not run this procedure until all of the following are true:

- A production D1 database exists and all migrations have been applied successfully.
- The Worker has a valid `BETTER_AUTH_SECRET` and HTTPS `APP_BASE_URL`.
- The Resend sender domain and Worker email secrets are configured and tested.
- Better Auth sign-in, email verification and password reset have passed end-to-end tests against the actual D1 database.
- A trusted EdSprout staff email address has been confirmed by the account owner.

## Controlled bootstrap sequence

1. Use a temporary, deployment-only server-side bootstrap operation. It must not be exposed as a public route, dashboard form, or permanent API endpoint.
2. Before creating anything, confirm that `platform_operators` contains no active or disabled operator records and that the target email is not already linked to an EdSprout user.
3. Use the pinned Better Auth 1.7.31 server API `auth.api.createUser` to create the first login identity with:
   - the confirmed staff email and display name;
   - a cryptographically random, unshared initial password;
   - role `admin`.
4. Do not return, display, log, or email the generated initial password. Request an email-verification message to the confirmed address. After verification, the staff member uses the normal Forgot password flow to set a password known only to them.
5. In one D1 batch, create the EdSprout `users` row with the Better Auth ID as `identity_subject`, then create the matching active `platform_operators` row. Do not create a tenant or customer membership as part of global operator setup.
6. Verify that the batch succeeded and that the new identity resolves through `src/identity.js`. If the D1 batch fails after Better Auth creates the login, stop and reconcile that exact unlinked identity before retrying. Never create a second auth identity for the same email.
7. Remove the temporary bootstrap operation from the deployed code immediately after successful setup. There must be no reusable bootstrap secret or public bootstrap endpoint left behind.

## Post-bootstrap verification

- Verify the staff email and set a private password through the normal password-reset flow.
- Sign in through the normal dashboard.
- Confirm `GET /api/me` resolves the expected EdSprout application user.
- Confirm `GET /api/platform/workspaces` succeeds for the operator.
- Confirm an ordinary client account receives a non-disclosing 404 from platform routes.
- Confirm a platform operator still cannot access a tenant unless they have a tenant membership.
- Confirm the Better Auth administrator role has only the configured `user.create` permission, not broad account-management powers.

## Current status

This procedure is documented but has **not** been executed. There is no production D1 database, Worker secret configuration, sender domain or live authentication environment yet. Do not create a real staff or client account until those prerequisites are complete.

## References

- Better Auth Admin plugin API: https://better-auth.com/docs/plugins/admin
- Better Auth email verification: https://better-auth.com/docs/concepts/email
- EdSprout authorization implementation: `src/access.js`, `src/identity.js`, `src/auth-permissions.js`
