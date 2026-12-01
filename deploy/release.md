# Release and account rollout

## GitHub and hosting

Merge through a pull request with **Lint, type-check, test, and build** passing.
The GitHub ruleset requires both for `main`. When CI passes on a push to `main`,
**Release** deploys that commit to staging. Production runs after the same commit
passes the staging mailbox smoke test. Use **Run workflow** on `main` to retry a
release after configuring the environments. Select production when retrying both
environments. Configure the
`production` environment with required reviewers and a deployment branch policy
for `main`.

Create separate GitHub environments and Vercel and Supabase projects for
`staging` and `production`. For Vercel projects rooted at `apps/web`, enable including source files outside that directory. Set
`APP_ORIGIN` to the canonical HTTPS origin and use the same value for
`NEXTAUTH_URL` in Vercel.

| GitHub variables | GitHub secrets |
| --- | --- |
| `APP_ORIGIN`, `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID`, `SUPABASE_PROJECT_REF` | `MIGRATION_DATABASE_URL`, `VERCEL_TOKEN`, `SUPABASE_ACCESS_TOKEN` |
| Staging also needs `STAGING_TEAM_ID`, `STAGING_MATCH_ID`, `MAILOSAUR_SERVER_ID` | Staging also needs `MAILOSAUR_API_KEY`. Set `VERCEL_AUTOMATION_BYPASS` on environments with deployment protection. |

Use a direct or session-pooler PostgreSQL URL that both psql and Prisma accept for migrations. The workflow deploys
the new web version without assigning the production domain, checks database
readiness, deploys the Edge Function, and promotes the web version. It then
checks the canonical host for the exact commit and verifies auth routes before
and after promotion. Staging smoke uses a dedicated Mailosaur inbox and
creates test accounts in the staging database.

For a web rollback, promote the previous known-good Vercel deployment. Leave the
additive migrations in place and check `/api/health/ready`, Credentials sign-in,
and Dashboard on staging with the older build. Once any Argon2id hashes are
written, the rollback deployment must be able to read bcrypt and Argon2id.
Rolling back the Edge Function requires an ordered writer for rows with a
provider watermark.

The web project needs `DATABASE_URL`, `NEXTAUTH_SECRET`, `NEXTAUTH_URL`,
`FOOTBALL_DATA_API_KEY` and the public Supabase variables in its Vercel Production
environment. Each release project uses its own database and origin. If you build
a Git Preview directly in Vercel, give its Preview environment a dedicated
staging database and its own auth configuration. The site release workflow uses
staging deployments for previews.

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
   `AUTH_PUBLIC_REGISTRATION=false`. Exercise the rollback on staging.
3. Verify the sending domain with Resend. Set `AUTH_MAIL_FROM` and a send-only
   `RESEND_API_KEY` on the worker. Generate a dedicated 2048-bit or larger RSA key
   pair. Give the web app `AUTH_MAIL_PUBLIC_KEY` and give the worker
   `AUTH_MAIL_PRIVATE_KEY`. Deploy the worker to a separate Vercel project to
   isolate the private key from the public web runtime. Both connect to the
   same environment's PostgreSQL database. Set `VERCEL_MAIL_PROJECT_ID` to include
   the worker in releases. Configure a shared worker secret and
   the worker's canonical URL in Vault, then apply
   [schedule-auth-email.sql.example](../supabase/schedule-auth-email.sql.example).
   Turn off email link rewriting for these transactional links. The token is
   carried in the URL fragment.
4. Give existing users the **Verify an existing account** link. It requires both
   inbox access and the current password and preserves the same User ID. Move
   verified administrators through the management process. Keep
   `AUTH_REQUIRE_VERIFIED=false` while existing users transition.
5. Enable `AUTH_ARGON2_WRITES=true`, `AUTH_REQUIRE_VERIFIED=true`, and
   `AUTH_PUBLIC_REGISTRATION=true` on staging. Enable `AUTH_KDF_METRICS=true` on
   staging to measure hash and verify duration in Vercel logs. Check mail send
   delay and retry failures over the release smoke. Check Push on two browsers
   and with A signing out, going offline, and B signing in on the same browser.
   Open a previously visited Dashboard and token page offline to verify the
   fallback and check that old score notifications are suppressed.
6. Enable the public flags on production only after the staging smoke and manual
   browser checks pass, owners of legacy accounts have a verification path, and
   the production PR rule is active. Keep public registration off during rollout
   until this point. The `/account` management page is outside this release.

## Live data

Apply [schedule-sync-live.sql.example](../supabase/schedule-sync-live.sql.example)
to schedule the minute job and the wider reconciliation window. Configure
`FIXTURE_SYNC_COMPETITIONS` as a space-delimited list of competition codes in
`staging-sync` and `production-sync`. Set the environment secrets
`FIXTURE_SYNC_DATABASE_URL` and `FOOTBALL_DATA_API_KEY`. The
[fixture workflow](../.github/workflows/sync-fixtures.yml) imports current-season
fixtures and standings twice an hour. The database CLI supports
`--competition=CODE --season=YYYY` for an explicit season.

During one match round, compare kickoff changes, new fixtures and live status
against the upstream source. Record when the provider updates, when PostgreSQL
receives it, and when Live shows it. The minute job checks known fixtures near
kickoff and across UTC days. The wider 15-minute job revisits older and
postponed fixtures. Live signals a delay if the minute job stops confirming its
provider poll.

## Production analytics audit

A read-only production audit on 30 November 2026 found no `player_stats` rows
and no shots or goal events with xG or coordinates in `match_events`. These were
the write targets of the removed local mock scripts. The tables therefore
contained no affected rows to compare with provider values or reimport.

The same production environment returned zero accounts, zero administrator
accounts and zero normalized email collisions in the read-only identity preflight.
