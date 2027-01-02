# QA & Testing

Football Analytics Platform uses **Jest** for unit and integration tests, **PostgreSQL** for database checks, and **Playwright** for browser and end-to-end tests. **GitHub Actions** runs all three on pull requests.

[End-to-end tests](#end-to-end-tests) · [Playwright browser tests](#playwright-browser-tests) · [Test cases by feature and platform](#test-cases-by-feature-and-platform) · [All automated Jest cases](#all-automated-jest-cases) · [Unit tests](#unit-tests) · [Integration tests](#integration-tests) · [Test suites](#test-suites) · [Run locally](#run-locally) · [GitHub Actions](#github-actions) · [Release checks](#release-checks)

## Testing at a glance

| Test type | How it works | Where it runs |
| --- | --- | --- |
| **Unit** | Jest calls a function or service and checks its output, errors, or side effects. Tests use fixtures and control time or randomness when needed. | Local and CI |
| **UI and browser behavior** | React Testing Library renders components in jsdom. jest-dom checks the rendered UI, focus, and accessible labels. A Node VM exercises service worker behavior. | Local and CI |
| **Playwright browser smoke** | Chromium navigates a local Next.js server and checks form validation, keyboard focus, locale and layout, and guest access. | Local and CI |
| **Playwright end-to-end** | Chromium exercises real NextAuth sign-in, API handlers, and persistent state in PostgreSQL through the public UI. | CI and opt-in local runs |
| **API and contracts** | Jest calls Next.js handlers with `Request` or `NextRequest` and checks status codes, headers, response bodies, and access rules. OpenAPI tests compare the spec with the actual routes. | Local and CI |
| **Integration with mocks** | Jest runs several application modules together and controls external responses from services such as Supabase, data providers, or SMTP. | Local and CI |
| **PostgreSQL integration and smoke** | Jest exercises handlers and workers against a real database and checks persisted rows, grants, retries, and concurrent updates. | CI and opt-in local runs |
| **Deployed HTTP and browser checks** | Node scripts verify a deployment over HTTPS. Chrome checks cover desktop and mobile layout and browser workflows. | On-demand release validation |

Jest 29 runs the JavaScript test files. ts-jest loads TypeScript and TSX source. The application uses Next.js 16, React 19, Tailwind CSS, Radix UI, TanStack Query, Zustand, Recharts, and NextAuth Credentials. Data and deployment use Prisma, PostgreSQL, Supabase Realtime and Deno Edge Functions, Vercel, and Docker Compose. Fastify, Express, Socket.IO, and Redis support local and legacy deployments. [Jest configuration](jest.config.cjs) · [Project stack](README.md#-tech-stack)

## Playwright browser tests

The browser smoke suite runs each case in desktop Chromium and mobile Chromium with Pixel 7 emulation. Search and club history use controlled API responses. Guest API status checks go to the local Next.js server. The smoke cases run without PostgreSQL. [Browser test source](apps/web/tests/browser.spec.mjs) · [Playwright configuration](playwright.config.mjs)

| ID | Scenario | Expected result |
| --- | --- | --- |
| PW-01 | Submit the blank login form, then enter a malformed email and toggle password visibility. | Chromium focuses the required email field, blocks malformed email, and toggles the password input between masked and visible. |
| PW-02 | Open global search, type a club name, and dismiss the dialog with Escape. | Search receives focus, renders the expected club link, and returns focus to the trigger when closed. |
| PW-03 | Visit Login with Vietnamese selected. | The page declares Vietnamese, shows Vietnamese form labels, and fits the viewport without horizontal overflow. |
| PW-04 | Open Dashboard as a guest, then request the Dashboard and Admin APIs. | Dashboard offers a sign-in link back to Dashboard. The APIs return 401 and 404 respectively. |
| PW-05 | Open Live with a finished match, add an active match in the next poll, then mark it finished. | The live badge only appears while a match is active. Finished matches appear under Recent results with an FT label. |
| PW-06 | Open a club detail page with one result and one upcoming fixture. Switch panels on mobile and measure the rendered titles. | Both titles are visible with at least 16 px clearance on each side and 12 px above the text. At 320 px the match link is readable and the page stays within the viewport. |

Run from the repository root after installing dependencies:

```bash
pnpm exec playwright install --only-shell chromium
pnpm test:e2e
```

Run a single browser project with `pnpm test:e2e --project=chromium-mobile`. If Google Chrome is already installed, `PLAYWRIGHT_CHANNEL=chrome pnpm test:e2e` runs both profiles with it. Open the generated HTML report with `pnpm exec playwright show-report`. Pixel 7 emulation covers viewport and touch settings. Physical-device, other browser engines, and Push workflows are covered separately in the test matrix.

**Local result** — All 14 Playwright runs passed with the installed Google Chrome and PostgreSQL enabled. The run included 12 browser smoke checks and 2 PostgreSQL-backed E2E checks across desktop and Pixel 7 emulation. The login page emitted a hydration warning about the decorative hero image's inline parallax style during the local run.

## End-to-end tests

**E2E-01 · Sign in, follow a club, verify persistence, and sign out.** A guest opens the club page, selects Follow team, and signs in through the real NextAuth form. The browser returns to the club, follows it, and reloads Dashboard. The test verifies the favorite in the rendered page and in PostgreSQL. Sign-out must revoke the session in PostgreSQL and make the Dashboard API return 401. The test creates and removes its own account, club, and season. It runs on desktop Chromium and Pixel 7 emulation. [E2E test source](apps/web/tests/account.e2e.spec.mjs)

Start and migrate a disposable localhost PostgreSQL database named `ci` or `ci_<letters>`. Set `DATABASE_URL` to that database before running the commands below. The account E2E skips when `PLAYWRIGHT_DATABASE_URL` is unset. GitHub Actions provides it from the migrated CI database.

```bash
pnpm db:migrate:deploy
PLAYWRIGHT_DATABASE_URL="$DATABASE_URL" pnpm test:e2e account.e2e.spec.mjs
```

## Unit tests

### Unit-focused suites

| File | What is tested |
| --- | --- |
| [lib.test.cjs](apps/web/tests/lib.test.cjs) | Name and team search, CSV escaping and formula protection, season ID validation, fixture ordering, and Push endpoint validation. |
| [xg.test.cjs](apps/web/tests/xg.test.cjs) | xG shot features, PPDA, passing networks, form cutoffs, and chronological separation of training and holdout data. |
| [pitch-identity.test.cjs](apps/web/tests/pitch-identity.test.cjs) | Retry expired identity transactions with a fresh lock. Stop after two retries and propagate unrelated errors immediately. |
| [prisma-adapter.test.cjs](apps/web/tests/prisma-adapter.test.cjs) | Validate database URLs, pool limits, schema selection, timeouts, and TLS configuration for both Supabase pooler ports. |

Run these suites with `pnpm test --runInBand apps/web/tests/{lib,xg,pitch-identity,prisma-adapter}.test.cjs` in Bash or Zsh.

### Unit cases in mixed suites

These files also contain API, middleware, or integration cases. The table lists examples of the unit cases in each file.

| File | Examples of unit cases |
| --- | --- |
| [epl-poisson.test.cjs](apps/web/tests/epl-poisson.test.cjs) | Fit the Poisson model directly and exclude same-day and future scores from training. |
| [auth.test.cjs](apps/web/tests/auth.test.cjs) | Reject unsafe redirect paths. |
| [health.test.cjs](apps/web/tests/health.test.cjs) | Check that the error logger records the route pattern and omits raw request and error details. |
| [match-detail.test.cjs](apps/web/tests/match-detail.test.cjs) | Deduplicate timeline goals, preserve simultaneous substitutions, and validate fixture and lineup data. |
| [security.test.cjs](apps/web/tests/security.test.cjs) | Validate public Supabase keys and allowed photo and website origins. |
| [team-roster.test.cjs](apps/web/tests/team-roster.test.cjs) | Match verified player aliases and resolve dated coach appointments. |

## Integration tests

### Application modules with mocked dependencies

- **Season simulation** runs the season service and Poisson model together. Test fixtures control standings, provider results, time, and randomness. [epl-poisson.test.cjs](apps/web/tests/epl-poisson.test.cjs)
- **Live-score sync** runs the Supabase Edge handler through fixture selection, score updates, and Push dispatch with mocked Supabase queries and provider responses. [live-sync.test.cjs](apps/web/tests/live-sync.test.cjs)
- **Account email** runs the mail worker and encrypted payload handling together. A stubbed Nodemailer transport simulates a temporary SMTP rejection and verifies the retry. [account-mail-worker.test.cjs](apps/web/tests/account-mail-worker.test.cjs)
- **Match insights** runs the route handler and insight service together with controlled database, session, and inference responses. It verifies that a score correction regenerates the summary. [match-insight.test.cjs](apps/web/tests/match-insight.test.cjs)

### Real PostgreSQL integration and smoke

The PostgreSQL suite connects Prisma to a migrated PostgreSQL 16 database and exercises restricted web and importer roles. It checks the saved state after each operation. Selected provider and Push tests communicate with local HTTP or HTTPS servers. [postgres-smoke.test.cjs](apps/web/tests/postgres-smoke.test.cjs)

| Feature | What the suite verifies |
| --- | --- |
| **Accounts** | Registration, verification, password reset across two sessions, expired and single-use codes, resend and lockout, profile edit limits, and account deletion. |
| **Admin and permissions** | Database role grants, Admin MFA, account role changes, session revocation, and concurrent administration that preserves an administrator. |
| **Dashboard and Stars** | Followed clubs, pagination, private prediction history, duplicate grants and revocations, the 10,000-Star balance cap, stakes, payouts, refunds, and ledger totals. |
| **Live scores and imports** | Shared PitchAPI snapshots, shot retry after full time, stale events, request budgets, replay-safe fixture and standings imports, and Premier League-only constraints. |
| **Player analytics** | An expired PitchAPI transaction rolls back and retries without duplicating player records or appearances. Roster updates preserve club history. Compare handles shared or missing data. Scouting credits the correct club after a transfer. |
| **Push and alerts** | Subscription ownership, goal and final notifications, retry after a real HTTPS connection reset, batching and expiry, and sanitized alert fields. |

## Test suites

All **21 suites** are automated with Jest. The test type identifies what each file exercises. Several suites cover more than one level.

| Test suite | Type | Coverage |
| --- | --- | --- |
| [Authentication](apps/web/tests/auth.test.cjs) | Unit and mocked integration | Invalid or locked credentials, hashed sessions, sign-out, expired tokens, reset/sign-in races, and safe redirects. |
| [Account mail worker](apps/web/tests/account-mail-worker.test.cjs) | Mocked integration | Encrypted codes, SMTP retry, and incomplete mail configuration. |
| [Community](apps/web/tests/community.test.cjs) | API | Public comment privacy, blank comments, ownership, and insight access. |
| [UI components](apps/web/tests/components.test.cjs) | UI | Accessible loading, empty and error states, search dialog focus, photo fallbacks, theme, and Push settings. |
| [Season simulation](apps/web/tests/epl-poisson.test.cjs) | Unit and mocked integration | Poisson fitting, historical cutoffs, standings points, and counting live results once. |
| [Health and readiness](apps/web/tests/health.test.cjs) | API and unit | Liveness, database probe timeout, release SHA, no-store, and sanitized logs. |
| [Shared utilities](apps/web/tests/lib.test.cjs) | Unit | Search, CSV formula protection, metrics, match ordering, stadiums, seasons, Push URL validation, and EN/VI translation keys. |
| [Live store](apps/web/tests/live-store.test.cjs) | Browser behavior | Polling alongside Realtime, timeout recovery, and freshness of empty snapshots. |
| [Live writer](apps/web/tests/live-sync.test.cjs) | Mocked integration | Fixture grouping across midnight, one-time score writes, idle requests, and Push dispatch after provider errors. |
| [Match detail](apps/web/tests/match-detail.test.cjs) | Unit and API | Fixtures, timeline, lineups, own goals, cards, shot maps and xG, passing networks, momentum, provider fallback, and Premier League scope. |
| [Match insights](apps/web/tests/match-insight.test.cjs) | API and mocked integration | Verified stats, score corrections, missing data, and fallback summaries. |
| [OpenAPI](apps/web/tests/openapi.test.cjs) | API contract | Route and security coverage, required inputs, and visibility of restricted routes. |
| [PitchAPI player identity](apps/web/tests/pitch-identity.test.cjs) | Unit | Timeout handling, retry delays, repeated validation, and error propagation. |
| [Prisma adapter](apps/web/tests/prisma-adapter.test.cjs) | Unit | PostgreSQL pool options, schema selection, strict TLS, and input validation. |
| [PostgreSQL smoke](apps/web/tests/postgres-smoke.test.cjs) | Real integration and smoke | Database permissions, accounts, Admin, Stars, imports, Live, analytics, and Push. |
| [API routes](apps/web/tests/routes.test.cjs) | API | Search, player form and career, Compare, maps, match pagination, live cache, dashboard access, and prediction validation. |
| [Scroll and motion](apps/web/tests/scroll-motion.test.cjs) | Browser behavior | Reduced motion, brand tilt, and card reveals after replacing the page shell. |
| [Web security](apps/web/tests/security.test.cjs) | Unit, API, and middleware | Same-origin writes, CSP, Admin access, safe links, redirect handling, timeouts, and request budgets. |
| [Service worker](apps/web/tests/service-worker.test.cjs) | Browser worker | Localized notifications, private cache rules, offline handling, and session changes. |
| [Team rosters and identities](apps/web/tests/team-roster.test.cjs) | Unit and API | Provider identity matching, roster and portrait fallbacks, shirt numbers, stadiums, and coach appointments. |
| [xG and tactical models](apps/web/tests/xg.test.cjs) | Unit and model regression | PPDA, passes, xG, missing positions, shootouts, form cutoffs, and training data leakage. |

## Test cases by feature and platform

Use this matrix to test a specific build. Each row gives the steps, expected result, and available evidence. **Manual** means the procedure needs a browser or device run. Record the actual result separately from the automated result.

For write cases, use a local or staging database with two test users, an MFA-enabled Admin, a test inbox, and fixtures in upcoming, live, finished, and cancelled states.

### Functional test cases

| ID | Scenario and steps | Expected result | Evidence |
| --- | --- | --- | --- |
| FUNC-01 | Register using a fresh address, get the code from a test inbox, and submit it. | The account is verified and can sign in. The code works once. | [DB smoke](apps/web/tests/postgres-smoke.test.cjs) |
| FUNC-02 | Resend a code. Try the original code, the current code, and a replay. | The original and replayed codes are rejected. The current code verifies the account. | [DB smoke](apps/web/tests/postgres-smoke.test.cjs) |
| FUNC-03 | Try an expired code and make repeated incorrect attempts on a fresh one. | Expired codes are rejected and repeated failures lock the fresh code. | [DB smoke](apps/web/tests/postgres-smoke.test.cjs) |
| FUNC-04 | Sign in as A in two sessions and B in another. Reset A's password. Retry the old sessions and sign in again. | A's old sessions and password fail. A can use the new password and B stays signed in. | [DB smoke](apps/web/tests/postgres-smoke.test.cjs) |
| FUNC-05 | Follow a club as A. Reload Dashboard as A, then open it as B. | A sees the saved club and its fixtures. B sees only B's own data. | [Playwright E2E for A](#end-to-end-tests) · [DB smoke for account isolation](apps/web/tests/postgres-smoke.test.cjs) |
| FUNC-06 | Change a profile display name and retry the change within the rolling week. | The first change is saved. The second is rejected until the edit window reopens. | [DB smoke](apps/web/tests/postgres-smoke.test.cjs) |
| FUNC-07 | Delete test account A through the confirmation flow. Reuse A's session and check B's account. | A's owned records are removed and the session fails. B's account remains accessible. | [DB smoke](apps/web/tests/postgres-smoke.test.cjs) |
| FUNC-08 | As Admin, submit an invalid MFA code and then a fresh valid code. Try a restricted action from a second session. | Invalid code fails. The verified session can act. The second session still needs MFA. | [DB smoke](apps/web/tests/postgres-smoke.test.cjs) |
| FUNC-09 | Change a test user's role or revoke sessions as an MFA-verified Admin. Reuse the affected session. | The old session is revoked and access follows the current role. | [DB smoke](apps/web/tests/postgres-smoke.test.cjs) |
| FUNC-10 | Grant and revoke Stars. Repeat each request ID, then try to exceed 10,000 or go below zero. | Each valid request changes the balance once. Excess credits or debits are rejected. Ledger totals match the balance. | [DB smoke](apps/web/tests/postgres-smoke.test.cjs) |
| FUNC-11 | Submit a free pick and a one-Star pick before kickoff. Repeat the staked request and try changing the locked pick. | Free pick costs zero. Stake is charged once. A change to the locked pick fails. | [DB smoke](apps/web/tests/postgres-smoke.test.cjs) |
| FUNC-12 | Settle a winning pick and cancel a different staked fixture. Replay the score and cancellation updates. | Payout and refund are credited once each. Prediction history and the wallet agree. | [DB smoke](apps/web/tests/postgres-smoke.test.cjs) |
| FUNC-13 | Apply a live score, replay an older event, then apply the final score. | The older event cannot overwrite the newer score. Settlement uses the final result. | [DB smoke](apps/web/tests/postgres-smoke.test.cjs) |
| FUNC-14 | Open finished matches with complete and partial analytics. Compare scoreboard, timeline, lineup, and shot map. | Verified data is consistent. Missing values stay unavailable and recorded zeroes remain zeroes. | [Match detail](apps/web/tests/match-detail.test.cjs) · [Release review](PROJECT-REVIEW.md) |
| FUNC-15 | Open Prediction and Standings for the same season. Transition a simulated live fixture to a recorded result. | Recorded points are preserved and the final fixture contributes once. | [Season simulation](apps/web/tests/epl-poisson.test.cjs) |
| FUNC-16 | Compare an outfield player and goalkeeper, then check a sparse-data or transferred player. | Metrics match the position and available coverage. Missing metrics stay unavailable and club attribution is correct. | [Routes](apps/web/tests/routes.test.cjs) · [DB smoke](apps/web/tests/postgres-smoke.test.cjs) |
| FUNC-17 | Subscribe as A, dispatch goal and full-time notifications, and sign in as B in the same browser profile. | Notifications open the correct match. The old subscription cannot serve A's alerts after the session changes. | [Worker](apps/web/tests/service-worker.test.cjs) · [Release review](PROJECT-REVIEW.md) |
| FUNC-18 | Read comments as a guest. As a user, submit blank text and try deleting another user's comment. | Public reads omit private identifiers. Blank text and unauthorized deletes are rejected. | [Community](apps/web/tests/community.test.cjs) |
| FUNC-19 | Run the fixture and standings import twice with the same source data. | The previous fixture IDs are reused and duplicate rows are prevented. | [DB smoke](apps/web/tests/postgres-smoke.test.cjs) |
| FUNC-20 | Open Matches with several matchdays and a mix of recent results and upcoming fixtures. | Matchdays are newest first and upcoming fixtures retain kickoff order. | [Ordering logic](apps/web/tests/lib.test.cjs) · **Manual page check** |

### UI, UX, and accessibility test cases

| ID | Scenario and steps | Expected result | Evidence |
| --- | --- | --- | --- |
| UX-01 | Open global search by keyboard, navigate results, follow a result, then reopen and dismiss the dialog. | The dialog has an accessible name, receives focus, links to the right entities, and returns focus on dismissal. | [Components](apps/web/tests/components.test.cjs) · **Manual keyboard check** |
| UX-02 | Load Dashboard with data, an empty account, a slow response, and a failed refresh. | Loading, empty, success, and error states are distinguishable. Previously loaded totals remain visible in the tested refresh case. | [Components](apps/web/tests/components.test.cjs) |
| UX-03 | Load Standings with a slow response and inspect it with a screen reader. | Loading is announced and decorative skeleton elements are skipped. | [Components](apps/web/tests/components.test.cjs) · **Manual screen reader check** |
| UX-04 | Open Team detail at 320, 390, and 1440 px. Inspect Upcoming Fixtures and Results with long club names. | Crests, labels, scores, and links fit the panel or its intended scroll area. The page has no unintended horizontal overflow. | [Playwright at 320 and 1440 px](#playwright-browser-tests) · **Manual at 390 px** |
| UX-05 | Open outfield and goalkeeper profiles at three widths. Inspect radar, recent results, club crests, and missing metrics. | Position-specific metrics are readable, team identifiers render correctly, and absent values have a clear unavailable state. | [Release radar checks](PROJECT-REVIEW.md) · **Manual full profile check** |
| UX-06 | On a narrow screen, navigate the match timeline, stats, tactics, and shot map. | Controls are reachable and labels, charts, and diagrams fit their intended containers. | [Release checks](PROJECT-REVIEW.md) · **Manual full tab check** |
| UX-07 | Simulate a missing player photo, then select another player or image source. | The fallback image or initials render. Changing source retries the image. | [Components](apps/web/tests/components.test.cjs) |
| UX-08 | Switch English and Vietnamese. Check labels, dates, counts, and notification text. | Translations display without raw keys and localized values stay readable. | [Catalog parity](apps/web/tests/lib.test.cjs) · **Manual visual check** |
| UX-09 | Switch system theme and reduced-motion settings. Navigate to another page. | Theme reflects the preference and reduced motion applies after navigation. | [Components](apps/web/tests/components.test.cjs) · [Motion](apps/web/tests/scroll-motion.test.cjs) |
| UX-10 | Open Stars dialogs at zero balance and at the cap. Enter invalid amounts and cancel a valid adjustment. | Buttons and input limits match the balance. Invalid values cannot be confirmed and cancelling makes no change. | **Manual dialog check** |
| UX-11 | Open a public page, Dashboard, and a token page. Go offline and revisit. | Public fallback can load. Private Dashboard and token contents stay out of the offline cache. | [Worker](apps/web/tests/service-worker.test.cjs) · [Release review](PROJECT-REVIEW.md) |

### Cross-browser and device test cases

Record OS, browser version, viewport, build SHA, and actual result when running each case. Recorded Chrome checks cover selected workflows and viewports. The other environments below are manual test procedures.

| ID | Environment and steps | Expected result | Evidence |
| --- | --- | --- | --- |
| PLATFORM-01 | Chrome desktop, 1440 px. Run Home, Live, Search, Standings, radar, and tactics. | Navigation works and analytics panels fit the viewport. | [Chrome release checks](PROJECT-REVIEW.md) |
| PLATFORM-02 | Chrome mobile viewport, 390 and 320 px. Run navigation, fixture tabs, Team panels, and player radar. | Main actions are reachable and content fits or scrolls in its intended region. | [Recorded radar and tactics checks at selected widths](PROJECT-REVIEW.md) · **Manual remaining checks** |
| PLATFORM-03 | Firefox desktop. Run keyboard search, sign-in, Dashboard, and chart interactions. | The same account and navigation flows work with readable charts and visible focus. | **Manual** |
| PLATFORM-04 | Edge on Windows. Check sign-in, logout, search, and resize across breakpoints. | Session state follows sign-in and logout. Tables and charts remain usable when resized. | **Manual** |
| PLATFORM-05 | Safari on macOS. Check sign-in, date formatting, chart gestures, and offline fallback. | Account flows and charts work on WebKit. Offline fallback preserves private-data boundaries. | **Manual** |
| PLATFORM-06 | Physical iPhone with Safari. Rotate, use touch navigation, and verify offline and Push where enabled and supported. | Controls remain reachable, private data stays out of offline cache, and a supported notification opens the right match. | **Manual** |
| PLATFORM-07 | Physical Android device with Chrome. Scroll, switch networks, recover the Live page, and open a test Push. | Touch controls remain usable, Live recovers, and the notification opens its match. | **Manual** |
| PLATFORM-08 | Tablet portrait and landscape. Open Team detail, Dashboard, Compare, and dialogs. | Panels fit both orientations and dialog actions stay visible. | **Manual** |

### API, security, and release test cases

Run quota and write scenarios against isolated local or staging data.

| ID | Request or action | Expected result | Evidence |
| --- | --- | --- | --- |
| API-01 | GET /api/health and GET /api/health/ready with a healthy database and then a failed probe. | Liveness is independent of PostgreSQL. Readiness returns 200 or 503 as appropriate with no-store and a sanitized failure. | [Health](apps/web/tests/health.test.cjs) |
| API-02 | GET /api/dashboard as a guest and as two signed-in users. | Guest receives 401. Each signed-in user receives their own dashboard and prediction data. | [Routes](apps/web/tests/routes.test.cjs) · [DB smoke](apps/web/tests/postgres-smoke.test.cjs) |
| API-03 | GET /api/admin as guest, USER, and ADMIN without MFA in this session. | Guest and USER receive 404. ADMIN without session MFA receives 403. | [DB smoke](apps/web/tests/postgres-smoke.test.cjs) |
| API-04 | POST /api/admin/mfa with malformed input, then a valid code and a replay. | Malformed input returns 400, a fresh code returns 200, and replay returns 403. | [MFA handler](apps/web/src/app/api/admin/mfa/route.ts) · [DB smoke](apps/web/tests/postgres-smoke.test.cjs) |
| API-05 | PATCH /api/admin/users/{userId} to adjust Stars. Replay the request ID and request an amount outside the balance bounds. | Valid request and exact replay return 204 with one adjustment. An out-of-balance operation returns 409. | [DB smoke](apps/web/tests/postgres-smoke.test.cjs) |
| API-06 | GET /api/teams/{teamId}/matches with invalid parameters, then request two valid pages. | Invalid input returns 400. Valid pages are bounded and supply a continuation offset. | [Routes](apps/web/tests/routes.test.cjs) |
| API-07 | GET /api/matches with an invalid status and then a valid live filter. | Invalid status returns 400. Live results use no-store. | [Routes](apps/web/tests/routes.test.cjs) |
| API-08 | GET /api/matches/{id}/shots for a fixture with verified analytics. Compare with its match stats. | Verified shot totals agree with the selected shot map. Coordinates retain the corresponding source information. | [Match detail](apps/web/tests/match-detail.test.cjs) · [Release review](PROJECT-REVIEW.md) |
| API-09 | PUT /api/predictions/matches/{matchId} with an invalid choice, a repeat of a saved pick, and a changed locked pick. | Invalid choice returns 400, exact replay succeeds without another debit, and a changed locked pick returns 409. | [Routes](apps/web/tests/routes.test.cjs) · [DB smoke](apps/web/tests/postgres-smoke.test.cjs) |
| API-10 | Exhaust a local user's prediction write budget. | Excess write returns 429 with Retry-After of 60 seconds. The wallet remains unchanged. | [DB smoke](apps/web/tests/postgres-smoke.test.cjs) |
| API-11 | GET /api/openapi and compare public paths, schemas, and security with implementation. | Public operations are documented and Admin-only paths stay out of the public spec. | [OpenAPI](apps/web/tests/openapi.test.cjs) |
| API-12 | Try same-origin and cross-origin protected writes, then inspect CSP on two HTML navigations. | Untrusted-origin writes are blocked and the two HTML responses use different CSP nonces. | [Security](apps/web/tests/security.test.cjs) |
| API-13 | Run the HTTPS deployment smoke checker against the intended build. | Readiness SHA matches the release, Credentials is available, and sensitive auth routes apply the expected caching and referrer headers. | [Deployment checker](tools/check-auth-deployment.mjs) |
| API-14 | Run the standalone benchmark for match detail, Compare, and search. | The responses pass scenario checks and the runner reports request, app, and database p95 latency. | [Benchmark](apps/web/tools/benchmark-performance.mjs) · [Recorded results](PROJECT-REVIEW.md#5-hiệu-năng-production) |

## Run locally

Run commands from the repository root.

```bash
pnpm install --frozen-lockfile
pnpm db:generate
pnpm test --ci --runInBand
```

| Task | Command |
| --- | --- |
| Run one file | `pnpm test --runInBand apps/web/tests/epl-poisson.test.cjs` |
| Watch for changes | `pnpm test:watch` |
| Generate coverage | `pnpm test:coverage --runInBand` |
| Run lint, type checks, and default tests | `pnpm check` |

For PostgreSQL smoke tests, set `DATABASE_URL` to a disposable local PostgreSQL 16 database named `ci` or `ci_<letters>`. Set up the Supabase-style roles and default privileges from the CI workflow. Then apply the migrations and enable the smoke flag. [CI database setup](.github/workflows/ci.yml)

```bash
pnpm db:migrate:deploy
RUN_POSTGRES_SMOKE=1 pnpm test --ci --runInBand apps/web/tests/postgres-smoke.test.cjs
```

Use `RUN_POSTGRES_SMOKE=1 pnpm test --ci --runInBand --coverage` to run every suite with PostgreSQL enabled.

**Local verification** — 235/235 Jest cases passed across 21 suites in one run with PostgreSQL enabled, including 24 PostgreSQL smoke cases.

## GitHub Actions

The CI workflow runs on pull requests, pushes to `dev` and `main`, and a weekly schedule. It uses Ubuntu, Node.js 22, and PostgreSQL 16. [CI workflow](.github/workflows/ci.yml)

1. Install from the frozen lockfile and run the dependency audit.
2. Create the test database roles, apply Prisma migrations, check for schema drift, and generate the Prisma client.
3. Run ESLint, TypeScript checks, and the Deno type check for the live-score Edge Function.
4. Run all Jest suites with `RUN_POSTGRES_SMOKE=1` and coverage enabled. Publish a coverage summary and upload the report artifact.
5. Install headless Chromium and run the Playwright desktop and mobile smoke and PostgreSQL-backed E2E suites. Upload the HTML report and traces on failure.
6. Build the workspace and verify that the standalone Next.js build includes the native Argon2 binary.

The scheduled [fixture import](.github/workflows/sync-fixtures.yml) and [analytics import](.github/workflows/sync-analytics.yml) workflows operate on project data. The PostgreSQL suite verifies the importer behavior in CI.

## Release checks

- **Deployed HTTP smoke** checks database readiness, release SHA, the NextAuth Credentials provider, and cache and referrer headers on account pages. A separate staging script uses Mailosaur for legacy email-link verification, account isolation, and password reset across sessions. [Deployment checker](tools/check-auth-deployment.mjs) · [Staging smoke](tools/staging-auth-smoke.mjs) · [Release runbook](deploy/release.md)
- **Chrome desktop and mobile** checks cover navigation, radar charts, tactics, shot maps, account switching, offline storage, and Push. The release review also records API and database checks such as matching timeline goals to the final score and shot-map totals to match statistics. [Project Review](PROJECT-REVIEW.md)
- **Performance** measures p95 request, application, and database timings for match detail, Compare, and search against a standalone build. [Benchmark script](apps/web/tools/benchmark-performance.mjs) · [Release measurements](PROJECT-REVIEW.md#5-hiệu-năng-production)

## All automated Jest cases

The complete local Jest run with PostgreSQL enabled passed **235/235 cases across 21 suites**. Expand a suite to see every case, including each parameterized input.

<details>
<summary>account-mail-worker.test.cjs (2 passed)</summary>

[Test source](apps/web/tests/account-mail-worker.test.cjs)

1. Gmail delivers the encrypted account code over SMTP and retries a temporary rejection
2. an incomplete Gmail configuration leaves pending messages untouched

</details>

<details>
<summary>auth.test.cjs (10 passed)</summary>

[Test source](apps/web/tests/auth.test.cjs)

1. unknown email and incorrect password both fail without skipping bcrypt
2. locked credentials fail before account lookup or bcrypt
3. HTTPS sign-in persists a hashed session ID and revokes it on sign-out
4. revoked, expired and legacy tokens cannot produce a valid session
5. a reset between password check and session issuance prevents session creation
6. blocks unsafe redirect //other.example/matches/1
7. blocks unsafe redirect /%5cother.example
8. blocks unsafe redirect https://other.example
9. blocks unsafe redirect /api/auth/session
10. blocks unsafe redirect /matches/42?token=leaked

</details>

<details>
<summary>community.test.cjs (4 passed)</summary>

[Test source](apps/web/tests/community.test.cjs)

1. anonymous users can read comments without author account identifiers
2. comment writes require authentication and reject blank text
3. normal users can delete only their own comments in the specified match
4. insights only generate for signed-in callers and use public cached reads

</details>

<details>
<summary>components.test.cjs (7 passed)</summary>

[Test source](apps/web/tests/components.test.cjs)

1. data labels distinguish simulated data from recorded data and expose their provider
2. the standings skeleton announces loading and hides decorative placeholders
3. Platform Overview distinguishes empty totals, failure and previously loaded totals
4. header search opens a named, focus-managed dialog and renders linked results
5. player photos fall back to the API, then initials, and retry when the source changes
6. display mode follows the system and clears old club color preferences
7. push settings restore an existing subscription and hide controls when the public key is removed

</details>

<details>
<summary>epl-poisson.test.cjs (4 passed)</summary>

[Test source](apps/web/tests/epl-poisson.test.cjs)

1. Premier League model fits the bundled results and excludes same-day and future scores
2. the provider result replaces the matching historical fixture for fitting
3. season simulations use the same historical model and keep recorded points
4. season simulations keep live fixtures until their final score counts once

</details>

<details>
<summary>health.test.cjs (6 passed)</summary>

[Test source](apps/web/tests/health.test.cjs)

1. liveness responds without querying the database
2. readiness probes the database and prevents caching
3. readiness identifies the exact release commit
4. readiness reports query errors without disclosing the database error
5. readiness bounds latency and shares a pending database probe
6. request error logs contain the route pattern and omit request or error details

</details>

<details>
<summary>lib.test.cjs (15 passed)</summary>

[Test source](apps/web/tests/lib.test.cjs)

1. only goalkeepers have a separate radar and table metric set
2. quotes CSV text, preserves signed numbers, and neutralizes formulas
3. classifies source inputs [] as unavailable
4. classifies source inputs ["REAL",null] as unavailable
5. classifies source inputs ["REAL"] as real
6. classifies source inputs ["GENERATED","GENERATED"] as generated
7. classifies source inputs ["REAL","GENERATED"] as mixed
8. uses literal substring searches and parses two-team queries
9. player name search folds marks and punctuation, accepts reversed names, and ranks exact matches first
10. builds symmetric Poisson outcomes for equal-scoring teams
11. season identifiers only accept positive decimal integers
12. team profiles and the team directory show the same current home venues as the club theme
13. orders the newest matchdays first and keeps future fixtures in kickoff order
14. accepts supported browser push endpoints and rejects other destinations
15. the English and Vietnamese catalogs expose the same message keys

</details>

<details>
<summary>live-store.test.cjs (3 passed)</summary>

[Test source](apps/web/tests/live-store.test.cjs)

1. refreshes the live snapshot every five seconds even with realtime connected
2. keeps the last score through a timed-out request and resumes reading the database
3. only a fresh provider snapshot can confirm an empty live feed

</details>

<details>
<summary>live-sync.test.cjs (3 passed)</summary>

[Test source](apps/web/tests/live-sync.test.cjs)

1. idle live writer does not spend a provider request
2. live writer groups relevant IDs across midnight and persists the verified provider result once
3. live writer dispatches queued push when the score provider returns 503

</details>

<details>
<summary>match-detail.test.cjs (34 passed)</summary>

[Test source](apps/web/tests/match-detail.test.cjs)

1. SoccerDataAPI distinguishes named player bookings from a separately reported card recipient
2. a separately verified coach booking resolves a provider minute discrepancy only for the matching fixture
3. PitchAPI networks retain inferred links when a receiving player has no recorded location
4. PitchAPI shots exclude own goals verified in the timeline and reject unexplained score gaps
5. ambiguous bookings remain unnamed when the provider has two events at the same minute
6. match stats use independently verified shot totals only when they agree with the selected shot map
7. a fixture-specific published shot total retains the differing original provider total
8. verified shot coordinates keep provider xG separate and are skipped after a score correction
9. Home review uses the latest match with a complete verified statistic and preserves real zeroes
10. match details use the score, lineup and goals written by the sync
11. opening a past scheduled match with no synced result makes no provider requests
12. concurrent Premier League match pages share one history load and fit
13. fixtures outside Premier League never produce a match detail or prediction
14. identical provider lookups share in-flight requests and retry after failure
15. historical match stats keep reported zero values and leave missing columns empty
16. stats fallback uses a unique verified archive match for 19/10/2024,Man United,Brentford,2,1,12,5,8,0
17. stats fallback uses a unique verified archive match for 19/10/2024,Man United,Brentford,1,1,12,5,8,0
18. stats fallback uses a unique verified archive match for 19/10/2024,Man United,Brentford,2,1,12,5,8,0 19/10/2024,Man United,Brentford,2,1,14,7,9,0
19. historical fixtures use official club crests when imported teams share the same name
20. the event feed deduplicates reported goals and retains simultaneous substitutions
21. supplemental details are served from the API-Football data persisted by the importer
22. missing saved details for a finished current-season fixture do not call a provider
23. finished match momentum uses verified timeline goals and cards when the event table has no usable events
24. momentum preserves usable match events without counting the imported timeline again
25. provider links expire when fixture identity changes and completeness requires distinct teams and players
26. PitchAPI verifies the fixture and final goal count, including own goals and substitutions
27. PitchAPI lineups require confirmed, unique starting XIs for both verified teams
28. PitchAPI lineup profiles use verified player links and preserve unmatched provider IDs
29. saved statistics serve from the database even for a league with an internal ID
30. archive matching uses portable club names but requires the same score and home-away sides
31. historical event summaries exclude shootouts and reject colliding provider team IDs
32. sums the three reported shot categories when Highlightly omits total shots
33. Highlightly keeps the named bench separate and preserves reported zero cards
34. fixture prediction uses complete discipline records in the season sample

</details>

<details>
<summary>match-insight.test.cjs (3 passed)</summary>

[Test source](apps/web/tests/match-insight.test.cjs)

1. post-match insights use verified snapshot stats and regenerate after a correction
2. insights preserve stored statistics when the verified snapshot has no values
3. a disabled inference provider still returns a correctly labelled verified match summary

</details>

<details>
<summary>openapi.test.cjs (3 passed)</summary>

[Test source](apps/web/tests/openapi.test.cjs)

1. every explicit App Router API operation is present in OpenAPI
2. security and request contracts describe comments, predictions and legacy writes
3. public OpenAPI omits operations reserved for administrators

</details>

<details>
<summary>pitch-identity.test.cjs (5 passed)</summary>

[Test source](apps/web/tests/pitch-identity.test.cjs)

1. an expired identity lookup retries with a new lock and a fresh fixture check
2. repeated expiry stops after two retries and surfaces the last error
3. does not retry P2028 when the transaction has not expired
4. does not retry P2002 when the transaction has not expired
5. does not retry P2024 when the transaction has not expired

</details>

<details>
<summary>postgres-smoke.test.cjs (24 passed)</summary>

[Test source](apps/web/tests/postgres-smoke.test.cjs)

1. PitchAPI registration rolls back an expired transaction and retries without duplicate appearances
2. browser grants and restricted backend database roles enforce their boundaries
3. one-time registration, ownership, Push and two-device recovery
4. a display name uses the signed-in account and can change only once per rolling week
5. dashboard returns a group for each followed club with independent fixture pagination
6. admin grants, concurrent picks, results and refunds charge and settle Stars exactly once
7. Star revocations are idempotent and the balance cap preserves match settlement and ledger totals
8. personal prediction and Star history paginate without exposing another account or losing wallet movements
9. administration rejects unauthorized users, revokes accounts, and preserves an administrator in concurrent writes
10. PitchAPI refresh shares one live snapshot, then retries missing coordinates after full time
11. the shared request budget accepts only the allotted requests during concurrent reservations
12. verified account deletion is scoped to one account and removes authentication and owned records
13. security alerts report login and registration spikes without identity or request data
14. dispatcher sends goal and final alerts once to followers and retries temporary failures
15. dispatcher retries a real HTTPS push after the endpoint resets the connection
16. dispatcher drains a queue across batches and skips aged deliveries and expired sessions
17. legacy verification preserves ownership and expired codes are rejected
18. resending replaces a code and five incorrect guesses lock the active code
19. Premier League-only constraint and API prevent cross-league writes and reads
20. older events and retries do not regress the fixture or its score
21. the scheduled fixture importer inserts matches and replaces standings idempotently
22. the current team import refreshes player details and roster membership without rewriting club history
23. Compare supports shared data and reports when common data is missing
24. Scouting attributes a transferred player to each club using that club’s current-season data

</details>

<details>
<summary>prisma-adapter.test.cjs (5 passed)</summary>

[Test source](apps/web/tests/prisma-adapter.test.cjs)

1. the pg adapter preserves the selected schema, pool limit and strict TLS
2. local databases use the public schema and a finite connection timeout
3. missing credentials or invalid pool options fail before opening a connection
4. Supabase pooler on port 5432 verifies the server with its own CA
5. Supabase pooler on port 6543 verifies the server with its own CA

</details>

<details>
<summary>routes.test.cjs (41 passed)</summary>

[Test source](apps/web/tests/routes.test.cjs)

1. player profile and similarities use the imported historical season and a same-position cohort
2. latest saved form is returned without provider calls and retains its source and match side
3. recent player form joins verified metrics once per match and compares recent rating windows
4. player shot map keeps source and coverage distinct from action events
5. touch maps retain their season, source and distinct match count
6. a PitchAPI heatmap keeps action counts and chooses one source for the season
7. a player shot map combines verified fixtures and uses one provider per fixture
8. a transferred player uses the current club match sample when the latest other-club match has another source
9. global search returns bounded, grouped results with links backed by entity IDs
10. search rejects a short query before reaching persistence
11. persons route trims input, limits result counts, and retains its cache policy
12. player comparison logs a correlation ID and omits raw database errors
13. comparison validates FORWARD and GOALKEEPER before loading stats
14. comparison validates GOALKEEPER and MIDFIELDER before loading stats
15. comparison validates FORWARD and null before loading stats
16. requests only identity fields for a preselected player
17. historical EPL players have no current club link when the club is outside the current EPL season
18. unrecorded players in a non-EPL league are rejected even if their club has historic EPL appearances
19. the EPL teams fallback only returns club fields, excluding other competitions and raw squads
20. comparison requests the selected clubs for the same season and withholds unverified fallback stats
21. comparison of FORWARD and FORWARD uses the latest shared recorded season without calling a provider
22. comparison of DEFENDER and MIDFIELDER uses the latest shared recorded season without calling a provider
23. comparison of MIDFIELDER and FORWARD uses the latest shared recorded season without calling a provider
24. comparison of FORWARD and DEFENDER uses the latest shared recorded season without calling a provider
25. comparison keeps recorded goalkeeper saves when another match lacks that metric
26. Opta metrics require the same export for direct comparison (true)
27. Opta metrics require the same export for direct comparison (false)
28. comparison uses recorded appearances for a legacy league ID and retains one-sided statistics
29. comparison aggregates recorded goalkeeper saves and keeps missing keeper stats null
30. comparison rejects competitions outside Premier League before fetching players
31. matches route rejects an invalid status and serves live results without caching
32. team match history validates identifiers, statuses and pagination before accessing the database
33. team match history returns bounded pages with a continuation offset
34. live feed can include only recent finished fixtures that have scores
35. concurrent live viewers share one database read and a newer snapshot expires promptly
36. player form uses the match score and real away-team appearance
37. player career does not use unverified stats or invent a timeline on database failure
38. player career keeps verified EPL details and only names for other clubs
39. dashboard rejects an anonymous request before reading favorites
40. dashboard returns club crests and current domestic ranks for followed teams
41. personal predictions reject values outside the supported choices

</details>

<details>
<summary>scroll-motion.test.cjs (1 passed)</summary>

[Test source](apps/web/tests/scroll-motion.test.cjs)

1. brand tilt and visible card reveals follow the motion preference after replacing the page shell

</details>

<details>
<summary>security.test.cjs (16 passed)</summary>

[Test source](apps/web/tests/security.test.cjs)

1. web proxy accepts a same-origin protected write without opening CORS
2. web proxy rejects cross-origin or originless browser writes and preflights {"host":"https://other.example","method":"PUT"}
3. web proxy rejects cross-origin or originless browser writes and preflights {"host":"null","method":"POST"}
4. web proxy rejects cross-origin or originless browser writes and preflights {"host":"https://other.example","method":"OPTIONS"}
5. web proxy rejects cross-origin or originless browser writes and preflights {"method":"PUT"}
6. public reads and service calls reach their respective handlers without a browser origin
7. HTML navigation gets a fresh CSP nonce for every request
8. Hugging Face sends the token only to the Hub even through multiple storage redirects
9. player photos and public website links reject unsafe origins and retain supported sources
10. admin navigations conceal the page before rendering, and admin writes require the same origin
11. forecast requires a session before provider calls and returns private responses
12. operational stats require the currently assigned ADMIN role
13. operational stats report service failure when the database cannot be read
14. Supabase public key validation rejects secret and service role keys
15. public quota rejects expensive reads without limiting the live feed
16. an exhausted provider budget blocks network calls and allowed calls have a timeout and reject redirects

</details>

<details>
<summary>service-worker.test.cjs (4 passed)</summary>

[Test source](apps/web/tests/service-worker.test.cjs)

1. a delivered push shows a localized score and opens its match on click
2. the worker leaves authenticated APIs and write requests to the network
3. HTML marked private or no-store and token URLs do not enter the offline cache
4. push is suppressed offline and after the active session changes

</details>

<details>
<summary>team-roster.test.cjs (38 passed)</summary>

[Test source](apps/web/tests/team-roster.test.cjs)

1. verified PitchAPI name aliases can resolve a different provider in the same dated club roster
2. the PitchAPI profile and confirmed lineup verify alternate IDs without conflating shirt numbers
3. an official roster ID is linked to the existing PitchAPI profile and conflicts remain unresolved
4. verified aliases match the correct provider player and dated club
5. existing provider identities survive roster updates and conflicting IDs are rejected
6. the scheduled importer resolves exactly one active Premier League season
7. team 57 serves official player IDs even when the stored roster and API-Football cannot be reconciled
8. the team picker includes a verified PitchAPI profile missing from the official squad
9. searches a competition roster when no local profiles match
10. rejects non-EPL competition and club roster requests
11. player search filters positions before the limit (teamId=57, FORWARD)
12. player search filters positions before the limit (teamId=57, OUTFIELD)
13. player search filters positions before the limit (teamId=57, GOALKEEPER)
14. player search filters positions before the limit (competition=PL, FORWARD)
15. player search filters positions before the limit (competition=PL, OUTFIELD)
16. player search filters positions before the limit (competition=PL, GOALKEEPER)
17. an unmatched search term returns an empty result without calling API-Football
18. team roster returns the full verified squad and includes alternate-source players with local IDs
19. a failed provider request falls back to the local roster and skips placeholder players
20. API-Football enriches the existing identity without replacing its ID
21. a verified photo ID takes precedence over another candidate with the same name
22. portrait lookup uses the player ID and accepts name matches with a verified birth date
23. uses the verified portrait for player 1731 without a provider lookup
24. uses the verified portrait for player 6451 without a provider lookup
25. a shared comparison link can recover the portrait by the exact player ID in its club roster
26. portrait lookup serves a placeholder when more than one identity matches
27. a temporary provider failure with no real fallback retains a 503
28. restores a missing shirt number from the latest verified lineup for the same club
29. uses Premier League for squad enrichment and the club-specific shirt number as fallback
30. resolves the club by name for squad numbers without querying season-restricted endpoints
31. uses the matched club venue from the cached team lookup even when its squad is unavailable
32. coach photo and career use the verified person from the matched club
33. the Arsenal team API supplies the verified coach profile if API-Football returns no team
34. a historical EPL club keeps its club profile without exposing the current non-EPL squad
35. a dated current coaching appointment can replace a stale coach from the primary provider
36. Manchester United uses the verified Pochettino appointment while the primary feed still lists Carrick
37. a later verified appointment supersedes the dated Manchester United correction
38. the last verified coaching appointment and club info survive an outdated primary response

</details>

<details>
<summary>xg.test.cjs (7 passed)</summary>

[Test source](apps/web/tests/xg.test.cjs)

1. PPDA uses opposition passes and defensive actions within the same pressing zone
2. the passing network uses recorded locations and successful passes
3. the dataset includes Premier League, La Liga and senior men’s and women’s World Cups
4. shot features reject missing coordinates and shootouts, and trained weights reward better locations
5. match shots use the trained form coefficients for an identified team and use shot-only weights otherwise
6. form uses earlier recorded results without the current match or other matches on the same date
7. the chronological split keeps the holdout date entirely out of training

</details>
