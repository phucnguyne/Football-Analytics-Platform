# Release and account rollout

## Deploying from main

Test changes on `dev` and merge through a pull request with **Lint, type-check,
test, and build** passing. The Vercel Git integration deploys `main`. The Vercel
project uses `apps/web` as its root and includes the repository's workspace
packages.

Vercel builds the web app and then runs `prisma migrate deploy` before publishing
the deployment. A failed migration stops that deployment. The migration step
uses the existing Production `DATABASE_URL`. For a Supabase shared transaction
pooler, it switches to session mode on port 5432. Set a
`MIGRATION_DATABASE_URL` in Vercel Production if migrations use separate
credentials or a separate direct connection.

The Vercel project uses its existing `NEXTAUTH_SECRET`, `NEXTAUTH_URL`,
`FOOTBALL_DATA_API_KEY`, and public Supabase variables. Keep System Environment
Variables enabled so the build identifies `main` and readiness reports the
deployed commit in the `X-Release-Sha` header. Set `NEXTAUTH_URL` to the exact
public web origin so sign-in, registration, and recovery accept requests from it.

For a web rollback, record the current deployment ID and use Instant Rollback to
select an eligible known-good deployment. Keep the additive migrations in place.
Check that the target deployment has the required environment configuration.
Once any Argon2id hashes are written, select a deployment with bcrypt and Argon2id
support. Verify `X-Release-Sha` and database readiness at `/api/health/ready`,
then test Credentials sign-in, Dashboard, and Live. Promote the intended
deployment after recovery to resume automatic production domain assignment.
[Vercel Instant Rollback](https://vercel.com/docs/instant-rollback)

Deploy the ordered `sync-live` Edge Function through Supabase after its database
migration has applied. The Vercel Git deployment builds the web app.

## Account rollout

1. Run [preflight-accounts.sql](../packages/database/prisma/preflight-accounts.sql)
   against the target before deploying. Review any duplicate groups privately.
   The migration backfills unique addresses and leaves colliding records on exact
   email login during the transition. Confirm ownership of each ID before
   assigning distinct addresses and backfilling the remaining original address.
   Keep existing IDs, roles and relations. Confirm administrator ownership through
   the existing management process before setting the verified timestamp.
2. Ship an additive migration and a dual-reader web release with
   `AUTH_ARGON2_WRITES=false`, `AUTH_REQUIRE_VERIFIED=false`, and
   `AUTH_PUBLIC_REGISTRATION=false`. Exercise rollback during development.
3. Enable 2-Step Verification on the Gmail sender account and create an
   [App Password](https://myaccount.google.com/apppasswords). Set
   `AUTH_MAIL_GMAIL_USER` to the sender's full Gmail address and
   `AUTH_MAIL_GMAIL_APP_PASSWORD` to the App Password on the worker. It connects
   to `smtp.gmail.com` over TLS on port 465. Set `AUTH_MAIL_GMAIL_USER` on the
   web app to show the same address under Contact support. The worker also supports
   Resend through `AUTH_MAIL_FROM` and `RESEND_API_KEY` when both Gmail settings
   are unset. Registration and password reset send six-digit codes that expire
   in ten minutes. Legacy verification links use the HTTPS `NEXTAUTH_URL` and
   carry tokens in the URL fragment.

   Generate a dedicated RSA key pair of at least 2048 bits. Give the web app
   `AUTH_MAIL_PUBLIC_KEY` and give the worker `AUTH_MAIL_PRIVATE_KEY`. Deploy
   the worker as the existing Node.js route on Vercel using server-only
   production variables. Configure `AUTH_MAIL_WORKER_SECRET` and store the
   matching secret and route URL in Vault, then apply
   [schedule-auth-email.sql.example](../supabase/schedule-auth-email.sql.example).
4. An existing user receives a verification link after entering the correct
   password at sign-in. Redeeming the link requires inbox access and the current
   password and preserves the same User ID. Move
   verified administrators through the management process. Keep
   `AUTH_REQUIRE_VERIFIED=false` while existing users transition.
5. Exercise the registration and recovery flows in development with
   `AUTH_ARGON2_WRITES=true`, `AUTH_REQUIRE_VERIFIED=true`, and
   `AUTH_PUBLIC_REGISTRATION=true`. Check real test inbox delivery and retry
   behavior before enabling public registration. Check Push on two browsers
   and with A signing out, going offline, and B signing in on the same browser.
   Open a previously visited Dashboard and token page offline to verify the
   fallback and check that old score notifications are suppressed.
6. Enable the public flags on production after the mail and browser checks pass,
   owners of legacy accounts have a verification path, and the production PR
   rule is active. The `/account` management page is outside this release.

## Live data

Apply [schedule-sync-live.sql.example](../supabase/schedule-sync-live.sql.example)
to schedule the 10-second live interval, automatic pacing for multiple provider
batches, one-minute recovery/idle baseline and wider reconciliation window.
The browser receives Realtime signals after a database update and retains its
five-second fallback poll. Configure
`FIXTURE_SYNC_COMPETITIONS` as a space-delimited list of competition codes in
`production-sync`. Set the environment secrets
`FIXTURE_SYNC_DATABASE_URL` and `FOOTBALL_DATA_API_KEY`. Use the Supabase session
pooler on port 5432 for the database connection from GitHub-hosted runners. The
[fixture workflow](../.github/workflows/sync-fixtures.yml) imports current-season
fixtures and standings twice an hour. The database CLI supports
`--competition=CODE --season=YYYY` for an explicit season.

When the provider adds a fixture or changes a kickoff in a configured
competition, verify that the next scheduled import writes the fixture ID and
kickoff to PostgreSQL and that Matches shows the change. Confirm that the
import step ran in GitHub Actions. The Live sync job checks known fixtures
near kickoff and across UTC days. The wider 15-minute job revisits older and
postponed fixtures. Live signals a delay if the sync job stops confirming
its provider poll.

## Production analytics audit

A read-only production audit on 30 November 2026 found no `player_stats` rows
and no shots or goal events with xG or coordinates in `match_events`. These were
the write targets of the removed local mock scripts. The tables therefore
contained no affected rows to compare with provider values or reimport.

The same production environment returned zero accounts, zero administrator
accounts and zero normalized email collisions in the read-only identity preflight.
