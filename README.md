<div align="center">

# ⚽ Football Analytics Platform

<a href="TESTING.md">QA &amp; Testing</a>

**A Premier League analytics platform for live scores, fixtures, match insights,
and player and team statistics.**

Competition data, statistics and club squads are limited to the Premier League.
Player career history can include clubs from other competitions as names only.
Dates, season statistics and fixtures are published only from verified Premier
League records.

[![Next.js](https://img.shields.io/badge/Next.js-16-black?style=flat-square&logo=next.js)](https://nextjs.org)
[![React](https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react)](https://react.dev)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?style=flat-square&logo=typescript)](https://typescriptlang.org)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16%2F17-4169E1?style=flat-square&logo=postgresql)](https://postgresql.org)
[![Prisma](https://img.shields.io/badge/Prisma-7-2D3748?style=flat-square&logo=prisma)](https://prisma.io)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind-4-38BDF8?style=flat-square&logo=tailwindcss)](https://tailwindcss.com)

<p>
  <a href="#getting-started">Getting Started</a> ·
  <a href="#api-reference">API Reference</a> ·
  <a href="#deployment">Deployment</a>
</p>

<h3>Demo</h3>

<p>
  <a href="https://football-analytics-platform-iota.vercel.app/">Open the web app</a>
</p>

</div>

---

## 📸 Features

| Feature                | Description                                                                             |
| ---------------------- | --------------------------------------------------------------------------------------- |
| 🟢 **Live scores**     | Scheduled score sync with Supabase Cron, Edge Functions, and Realtime       |
| 📅 **Fixtures**        | League and date filtering for the fixture calendar                         |
| 📊 **Match statistics**| Shots, possession, xG, cards, and corners                                  |
| 🗺️ **Shot maps**       | xG-weighted shot visualizations                                            |
| 🕸️ **Passing networks**| Average player positions and passing volume                               |
| 🏆 **Standings**       | League tables with promotion and relegation zones                          |
| 👥 **Teams**           | Team profiles, squads, and scouting reports                                |
| ⭐ **Players**         | Profiles, radar charts, form trends, and career statistics                  |
| 📈 **Analytics**       | Heatmaps, build-up patterns, PPDA, and player comparisons                   |
| 🔐 **Authentication**  | NextAuth.js credentials-based sign-in                                      |
| 🆓 **External data**   | Football data from football-data.org when an API key is configured          |

---

## 🏗️ Architecture

```mermaid
flowchart LR
    Browser[Browser]
    Web[Next.js on Vercel<br/>Web UI and API routes]
    Database[(Supabase PostgreSQL<br/>matches and match_scores)]
    Cron[Supabase Cron<br/>10s during live play / 60s otherwise]
    Function[Edge Function<br/>sync-live]
    Realtime[Supabase Realtime]

    Browser -->|HTTP| Web
    Web -->|Prisma| Database
    Cron --> Function
    Function -->|Update today's scores| Database
    Database -->|Database changes| Realtime
    Realtime -->|Realtime subscription| Browser
```

Production live scores use Supabase Cron, an Edge Function, and Supabase
Realtime. `apps/api`, `apps/realtime`, and Redis remain available for local or
legacy VM deployments; Vercel does not run the long-lived Socket.IO service.

Docker Compose provides PostgreSQL and Redis for local development. The web,
API, and realtime Node.js applications run locally with `pnpm dev`.

---

## 🛠️ Tech Stack

### Frontend (`apps/web`)

| Tool             | Version | Purpose                                     |
| ---------------- | ------- | ------------------------------------------- |
| Next.js          | 16      | App framework — SSR, App Router, API Routes |
| React            | 19      | UI library                                  |
| TypeScript       | 5       | Type safety                                 |
| Tailwind CSS     | 4       | Utility-first styling                       |
| Radix UI         | latest  | Accessible headless components              |
| Zustand          | 4.5     | Client state management                     |
| TanStack Query   | 5       | Server state & data fetching                |
| Recharts         | 2       | Charts (radar, area, bar)                   |
| Supabase JS      | 2       | Browser subscriptions to live match changes |

### Backend

| App             | Tool                | Purpose                      |
| --------------- | ------------------- | ---------------------------- |
| `apps/web`      | Next.js API Routes  | REST endpoints for all pages |
| `apps/api`      | Fastify 4           | Internal live-scores service |
| `apps/realtime` | Express + Socket.io | Legacy standalone WebSocket server |

### Database & Infrastructure

| Tool           | Version | Purpose                                                                    |
| -------------- | ------- | -------------------------------------------------------------------------- |
| PostgreSQL     | 16 / 17 | Local Docker / Supabase production database                               |
| Prisma         | 7       | Type-safe ORM + migrations                                                 |
| Redis          | 7       | Local development and legacy Socket.IO deployments                        |
| Docker Compose | v2      | Local DB + Redis containers                                                |

---

## 📁 Project Structure

```
Football-Analytics-Platform/          ← monorepo root
│
├── apps/
│   ├── web/                          # Next.js 16 — UI + API Routes  :3000
│   │   └── src/
│   │       ├── app/
│   │       │   ├── matches/, teams/, players/, standings/
│   │       │   └── api/              # REST handlers (see API Reference)
│   │       ├── components/           # players/, matches/, tactics/, ui/
│   │       ├── lib/                  # db-helpers, generators, analytics
│   │       └── providers/            # QueryProvider, SessionProvider
│   │
│   ├── api/                          # Fastify — legacy live-scores API :3002
│   │   └── src/
│   │       ├── routes/live-scores.ts
│   │       └── lib/prisma.ts
│   │
│   └── realtime/                     # Express + Socket.IO server :3001 (legacy)
│       └── src/
│           ├── socket/               # match, player, notification sockets
│           ├── handlers/             # event handlers
│           ├── middleware/           # auth (JWT), rateLimit, logger
│           └── config/env.ts
│
├── packages/
│   ├── database/                     # Prisma schema + migrations + seed
│   │   └── prisma/schema.prisma
│   ├── config/                       # Shared env config
│   ├── shared/                       # Shared utilities
│   └── types/                        # Shared TypeScript types
│
├── docker-compose.yml                # PostgreSQL :5433 + Redis :6379
├── docker/Dockerfile                 # Container build for the web app
├── package.json                      # Root scripts (pnpm -r dev/build)
└── pnpm-workspace.yaml
```

---

<a id="getting-started"></a>
## 🚀 Getting Started

### Prerequisites

- [Node.js](https://nodejs.org) 22.18+ on the 22.x line, or 24+
- [pnpm](https://pnpm.io) 11.24.0 — `npm install -g pnpm@11.24.0`
- [Docker Desktop](https://www.docker.com/products/docker-desktop/) (for PostgreSQL + Redis)

---

### Step 1 — Clone & install

```bash
git clone <your-repository-url>
cd Football-Analytics-Platform

pnpm install
```

---

### Step 2 — Configure environment

Copy the example env files and fill in your values:

```bash
# Root (Docker credentials)
cp .env.example .env

# Next.js app
cp apps/web/.env.example apps/web/.env

# Fastify API
cp apps/api/.env.example apps/api/.env

# Realtime Socket.io server
cp apps/realtime/.env.example apps/realtime/.env

# Standalone Prisma and seed commands
cp packages/database/.env.example packages/database/.env

# Local development and production release
cp packages/database/.env.development.example packages/database/.env.development
cp packages/database/.env.production.example packages/database/.env.production
```

For local development, set `DATABASE_URL` in `packages/database/.env.development`
to the Docker database. `pnpm dev` passes that same URL to all three apps.
Use the same URL in the app env files if you launch an app on its own. The
default URL is:

```env
DATABASE_URL="postgresql://postgres:change_me@localhost:5433/football?schema=public"
```

Set the same local password in the root `.env` and the local `DATABASE_URL`
values. URL-encode reserved characters in the password when placing it in a
PostgreSQL URL. Keep the production database URL only in
`packages/database/.env.production` or the hosting provider's secret settings.

Configure each service:

```env
# apps/web/.env
NEXTAUTH_SECRET="<random secret, at least 32 characters>"
NEXTAUTH_URL="http://localhost:3000"
FOOTBALL_DATA_API_KEY="your_free_key_from_football-data.org"
FOOTBALL_DATA_API_URL="https://api.football-data.org/v4"
NEXT_PUBLIC_SUPABASE_URL="https://your-project.supabase.co"
NEXT_PUBLIC_SUPABASE_ANON_KEY="your-supabase-anon-key"

# apps/api/.env
PORT=3002
HOST=0.0.0.0
NODE_ENV=development
WEB_APP_URL="http://localhost:3000"
REALTIME_INTERNAL_URL="http://localhost:3001"
INTERNAL_SERVICE_SECRET="<random secret, at least 32 characters>"

# apps/realtime/.env
REALTIME_PORT=3001
NEXT_PUBLIC_APP_URL="http://localhost:3000"
INTERNAL_SERVICE_SECRET="<same value as apps/api/.env>"
REDIS_URL="redis://localhost:6379"

# packages/database/.env: local Docker URL; API key is used by seed and manual sync scripts
```

> **Note:** Docker exposes PostgreSQL on host port `5433` and maps it to
> container port `5432`. Use separate values for `NEXTAUTH_SECRET` and
> `INTERNAL_SERVICE_SECRET`; share each only with the services that require it.
> Never commit real `.env` files.

---

### Step 3 — Start the database

```bash
# Start PostgreSQL + Redis only (not the app)
docker compose up -d postgres redis

# Verify they are healthy
docker compose ps
```

---

### Step 4 — Set up the database

`pnpm apply:dev` reads `packages/database/.env.development`, applies pending
migrations, creates and applies a migration for any new Prisma schema changes,
and regenerates Prisma Client. Pass a descriptive name when changing the schema,
for example `pnpm apply:dev player_provenance`.

```bash
pnpm apply:dev

# Optional initial fixture import
pnpm db:sync-current:dev
```

For a one-time current-season import, use the target-specific command and env
file for the database you intend to update:

```bash
pnpm db:sync-current:dev         # reads packages/database/.env.development
pnpm db:sync-current:production  # reads packages/database/.env.production
```

Both env files need `DATABASE_URL` and `FOOTBALL_DATA_API_KEY`. The dedicated
commands load only their named file, so they do not depend on or change
`packages/database/.env`.

To run a one-time live sync against the local database, use:

```bash
pnpm db:sync-live
```

Production live scores are refreshed by the Supabase Cron job and Edge
Function; do not run the local watcher as a Vercel production worker.

---

### Step 5 — Run the dev servers

```bash
pnpm dev
```

This first applies database changes and generates Prisma Client, then starts
all three workspace applications. The web dev command also starts a local
score worker when its PostgreSQL database is local and `FOOTBALL_DATA_API_KEY`
is configured. It checks for eligible matches immediately and every minute,
and stops with the web dev server. Code edits reload in the running dev servers.
After a Prisma schema edit, restart with `pnpm dev` to load the regenerated
client. Use `pnpm apply:dev` when you only want to apply the database changes.
The Fastify API and Socket.IO service are used for local or self-hosted setups.

| App             | URL                   | Description         |
| --------------- | --------------------- | ------------------- |
| `apps/web`      | http://localhost:3000 | Next.js — main UI   |
| `apps/realtime` | http://localhost:3001 | Legacy Socket.IO server |
| `apps/api`      | http://localhost:3002 | Legacy Fastify API      |

---

### Subsequent runs (after first setup)

```bash
docker compose up -d postgres redis   # if not already running
pnpm dev
```

---

<a id="api-reference"></a>
## 📡 API Reference

The production API is served by the Next.js application at `/api/*`. Dynamic
route segments are shown in brackets. Use `/api/health` for liveness and
`/api/health/ready` for database connectivity.

Open **`/api/docs`** for Swagger UI or fetch **`/api/openapi`** for the OpenAPI 3.1
document. It covers the web API and the self-hosted Fastify and realtime HTTP
service endpoints. Use the signed-in browser for session-protected reads.
Swagger's interactive requests are limited to GET.

### Matches

| Method | Route                              | Description                    |
| ------ | ---------------------------------- | ------------------------------ |
| GET    | `/api/matches`                     | Matches; defaults to `IN_PLAY,PAUSED` |
| GET    | `/api/matches/[id]`                | Match details and score        |
| GET    | `/api/matches/[id]/stats`          | Match statistics               |
| GET    | `/api/matches/[id]/tactics`        | Tactical analysis              |
| GET    | `/api/matches/[id]/shots`          | Match shot data                |
| GET    | `/api/matches/[id]/provider-events`| Provider match events          |
| GET    | `/api/health`                      | Web service liveness check     |
| GET    | `/api/health/ready`                | Database readiness (200 or 503) |

Use the comma-separated `status` query parameter to filter `/api/matches`, for
example `?status=IN_PLAY,PAUSED`.

### Competitions

| Method | Route                                | Description                  |
| ------ | ------------------------------------ | ---------------------------- |
| GET    | `/api/competitions/[code]/matches`   | Premier League matches |
| GET    | `/api/competitions/[code]/standings` | League table                 |
| GET    | `/api/competitions/[code]/teams`     | Premier League teams         |
| GET    | `/api/competitions/[code]/seasons`   | Premier League seasons          |

### Players

| Method | Route                       | Description                     |
| ------ | --------------------------- | ------------------------------- |
| GET    | `/api/persons`              | Search players (`?query=salah`) |
| GET    | `/api/persons/[id]`         | Player profile + stats          |
| GET    | `/api/persons/[id]/form`    | Form trend (last N matches)     |
| GET    | `/api/persons/[id]/career`  | Career statistics timeline      |
| GET    | `/api/persons/[id]/similar` | Similar players                 |
| GET    | `/api/persons/[id]/heatmap` | Player heatmap data              |
| GET    | `/api/persons/[id]/photo`   | Player photo                     |
| GET    | `/api/persons/compare`      | Head-to-head comparison         |

### Teams

| Method | Route                      | Description              |
| ------ | -------------------------- | ------------------------ |
| GET    | `/api/teams/[id]`          | Team profile             |
| GET    | `/api/teams/[id]/matches`  | Team fixture list        |
| GET    | `/api/teams/[id]/scouting` | Opponent scouting report |

### Other

| Method | Route                     | Description               |
| ------ | ------------------------- | ------------------------- |
| GET    | `/api/predictions/season` | Season finish predictions (signed in) |
| GET    | `/api/platform-stats`     | Platform overview metrics (administrator) |
| *      | `/api/auth/[...nextauth]` | NextAuth.js authentication |

---

<!-- Legacy VM + Socket.IO deployment retained for reference. The production
Supabase path below does not use this server contract.

## 🔌 Legacy WebSocket Events

Connected to `apps/realtime` (default `http://localhost:3001`).

```
Client emits:
  match:join               { matchId }    – join a match room
  match:leave              { matchId }    – leave a match room
  match:get-score          { matchId }    – request the current score
  match:get-all-live                       – request all live matches
  notification:subscribe   { matchId }    – subscribe to match notifications

Server broadcasts:
  score:updated           { matchId, homeScore, awayScore, minute, status }
  match:score             LiveScore
  match:goal              { event, score }
  match:status             LiveScore
  player:stats             PlayerStats
  notification:push        Notification
```

Redis backs shared live-score state and rate limits, and the Socket.io Redis
adapter distributes room broadcasts across realtime instances. Redis is
optional in development (without `REDIS_URL`, realtime uses in-memory state),
but required in production. Use a private Redis endpoint with authentication
and `rediss://` when connecting over an untrusted network. Deploy the realtime
service separately from the web container behind your HTTPS ingress and point
all instances at the same Redis deployment. `REALTIME_MAX_CONNECTIONS` limits
concurrent Socket.IO connections per instance and defaults to 1,000.

---

-->

<a id="deployment"></a>
## 🚀 Production deployment (Vercel + Supabase)

### Production site

The current production domain is
[football-analytics-platform-iota.vercel.app](https://football-analytics-platform-iota.vercel.app/).
Test changes on `dev`, then merge a checked pull request into `main`. Vercel
builds `main`, applies the committed Prisma migrations, and publishes the web app.
See the [production release instructions](deploy/release.md).

### Architecture and required setup

- **Web and API routes:** Next.js hosted on Vercel.
- **Database:** Supabase PostgreSQL, accessed by the app through Prisma.
- **Live score updates:** Supabase Cron calls the `sync-live` Edge Function
  every 10 seconds when a match is live and the eligible fixtures fit in one
  provider batch (25 fixtures). With two or three batches the interval grows
  to 20 or 30 seconds, keeping accelerated sync within six provider requests
  per minute. Idle periods, larger batches and failed polls use the one-minute
  baseline. The function
  fetches eligible matches from football-data.org and updates existing `matches`
  and `match_scores`. PostgreSQL publishes a minimal
  signal through `live_match_updates`, then browsers refetch the public API.
- **Initial data import:** `pnpm db:sync-current:production` manually imports
  the current competition season into Supabase. The scheduled function does
  not create missing fixtures.
- **Socket.IO, Fastify, and Redis:** legacy/self-hosted services; they are not
  needed for this Vercel production setup.

### 1. Vercel environment variables

In Vercel open **Project → Settings → Environment Variables**. Add these for
**Production**, then deploy from `main`. The `dev` branch is used for testing.

| Variable | Value |
| --- | --- |
| `DATABASE_URL` | Supabase **Transaction Pooler** connection string; keep it private |
| `NEXTAUTH_SECRET` | Random secret, at least 32 characters |
| `NEXTAUTH_URL` | `https://football-analytics-platform-iota.vercel.app` |
| `NEXT_PUBLIC_APP_URL` | `https://football-analytics-platform-iota.vercel.app` |
| `FOOTBALL_DATA_API_KEY` | API token from football-data.org (server-side only) |
| `NEXT_PUBLIC_SUPABASE_URL` | `https://vdgozqxytqssjusxgxbt.supabase.co` |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase publishable/anon key from **Project Settings → API Keys** |

Do not add `/rest/v1` to the Supabase URL. Never put the database password,
`SUPABASE_SERVICE_ROLE_KEY`, or any secret in a `NEXT_PUBLIC_` value. After
changing variables, use **Deployments → Redeploy** so the production build
receives them.

### 2. Supabase schema and live updates

1. Merge to `main` to run the Vercel build and apply the Prisma migrations.
   The build uses the session pooler for migrations when the app's
   `DATABASE_URL` is a Supabase transaction-pooler URL. The migrations add
   the schema, row policies and public Realtime signal. The web app's
   subscription uses `live_match_updates`. For a new database, import fixtures with
   `pnpm db:sync-current:production` after migration. If the database was created
   using `db:push`, reconcile and baseline its existing schema against the
   committed migration history before applying pending migrations.
2. In **Database → Extensions**, make sure `pg_cron`, `pg_net`, and
   `supabase_vault` are enabled.
3. After the Prisma migrations are applied, deploy a function named `sync-live` in **Edge Functions** using
   [`supabase/functions/sync-live/index.ts`](supabase/functions/sync-live/index.ts).
   Add these function secrets in its **Secrets** settings:
   `FOOTBALL_DATA_API_KEY` and `SYNC_FUNCTION_SECRET` (a random private value).
   Supabase provides `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` to Edge
   Functions automatically. The function calls the service-only
   `apply_live_match_updates` database function to commit status and score together.
4. In **SQL Editor**, run
   [`supabase/schedule-sync-live.sql.example`](supabase/schedule-sync-live.sql.example)
   once after replacing its example values. The script stores `project_url`,
   `publishable_key`, and `sync_secret` in Vault, then creates the live-score
   Cron job with a 30-second live interval and a one-minute baseline. Use the
   base project URL (no `/rest/v1` or trailing slash), the
   publishable/anon key, and the same random sync secret configured on the
   Edge Function. Do not rerun the Vault `create_secret` statements if those
   secret names already exist.

These steps describe the dashboard setup currently in use. The SQL and function
source are committed here for review and reuse. Changing a function file in
GitHub does not itself update the deployed Supabase function; deploy changed
function code separately from Supabase **Edge Functions**.

### 3. Verify the scheduled sync

Run these queries in Supabase **SQL Editor**:

```sql
select jobname, schedule, command from cron.job;

select status_code, content, error_msg, created
from net._http_response
order by created desc
limit 10;
```

`200` with `{"ok":true,"processed":0}` means the function was reached but
found no provider matches for today (or no matching IDs already in the DB).
When a match is scheduled for today, `processed` should be greater than zero.
Dashboard Edge Function Logs can be empty on successful runs; inspect
`net._http_response` and `cron.job_run_details` for Cron results.

If the production database has not been populated yet, configure
`packages/database/.env.production` with the Supabase `DATABASE_URL` and
`FOOTBALL_DATA_API_KEY`, then run from the repository root:

```bash
pnpm db:generate
pnpm db:sync-current:production
```

For the local Docker database, configure `packages/database/.env.development`
and run `pnpm db:sync-current:dev`. Each command loads only its named env file,
so it won't switch the target configured for the other command. These commands
import/update the current Premier League season. Do not run `db:push` against
production as a routine deploy step; use reviewed Prisma migrations when
changing the schema. If a Supabase Free project is paused, restore it from the
Supabase Dashboard before Cron, Realtime, or website database access can work
again.

---

## 🐳 Docker

```bash
# Start infrastructure (PostgreSQL + Redis) — for local dev
docker compose up -d postgres redis

# Stop infrastructure
docker compose down

# Build and run the local web container with PostgreSQL and Redis
docker compose --env-file .env --env-file apps/web/.env --profile prod up -d --build

# View logs
docker compose logs -f postgres
```

> **For local development**, only run `postgres` and `redis` via Docker.  
> The Node.js apps (`web`, `api`, `realtime`) run locally with `pnpm dev`.

For local development, the application processes run on your computer, so
`DATABASE_URL` must use `localhost:5433`. Containers on the Compose network use
the hostname `postgres` and container port `5432` instead.
The Docker build receives the Supabase URL and publishable key for the browser
bundle. Server credentials are injected at runtime through the web env file.

### View the Docker PostgreSQL database in DBeaver

After `docker compose up -d postgres`, create a PostgreSQL connection in DBeaver:

| Setting  | Value                                                      |
| -------- | ---------------------------------------------------------- |
| Host     | `localhost`                                                |
| Port     | `5433`                                                     |
| Database | `POSTGRES_DB` from the root `.env` (default: `football`)   |
| Username | `POSTGRES_USER` from the root `.env` (default: `postgres`) |
| Password | `POSTGRES_PASSWORD` from the root `.env`                   |

Test the connection, then browse `Databases → football → Schemas → public →
Tables`. Run `pnpm apply:dev` from the repository root first to apply the
committed schema and triggers. To view relationships,
right-click the `public` schema or selected tables and choose **ER Diagram**.

The named Docker volume preserves database data when containers stop. Avoid
`docker compose down -v` unless you intend to delete that data.

---

## 🔧 Useful Scripts

```bash
pnpm dev                   # apply local schema changes and start all dev apps
pnpm apply:dev [name]      # apply local schema changes without starting apps
pnpm build                 # build all apps
pnpm lint                  # lint the web workspace
pnpm check                 # lint, type-check, and run tests

pnpm db:generate           # (re)generate Prisma client
pnpm db:push               # sync schema to DB (no migration file)
pnpm db:migrate            # create a named migration
pnpm db:migrate:deploy     # standalone migration command using the configured DATABASE_URL
pnpm db:seed               # seed sample data
pnpm db:studio             # open Prisma Studio at localhost:5555
pnpm db:sync-current:dev   # import current fixtures into local Docker DB
pnpm db:sync-current:production # import current fixtures into Supabase
pnpm db:audit-analytics development # read-only counts and data provenance in the local database
pnpm db:audit-analytics production  # read-only counts and migration history in Supabase
pnpm db:sync-live          # one-time live sync using packages/database/.env
pnpm db:sync-live:watch    # local repeating sync; not a Vercel worker

# Run a single app
pnpm --filter @app/web       dev
pnpm --filter @app/api       dev
pnpm --filter @app/realtime  dev
```

To populate verified historical Premier League scouting, career, and comparison
data, import the official fixture IDs for a season first, then match the
API-Football profiles. Pairing requires a matching player name and date of birth,
or an existing verified provider ID. The importer keeps each club and season
separate. Preview a single club with `--team=42 --pages=1`.

```bash
pnpm db:sync-current:production --season=2024
pnpm db:import-api-football production --season=2024 --team=42 --pages=1
pnpm db:import-api-football production --season=2024 --write
```

The API-Football importer reads the provider configuration from the shell or
`apps/web/.env` and uses the named database environment. Resume a partial
import with `--from-team=ID --page=N` after the provider quota resets.

### Verified match details

Use the match details import to preload results from the public statistics archive or
to enrich fixtures with events, statistics and confirmed lineups from an API.
Fixtures are paired using the competition, teams, date and recorded score. The
import previews coverage by default. Add `--write` to save it to the selected database.

```bash
pnpm db:sync-match-details development --source=archive --write
pnpm db:sync-match-details development --source=highlightly --league="Premier League" --requests=80 --write --watch
pnpm db:sync-match-details development --source=api-football --league="Premier League" --season=2026 --requests=40 --write
pnpm db:sync-match-details development --source=pitch-api --current-season --latest-first --requests=250 --write
```

Set `HIGHLIGHTLY_API_KEY` in the selected database environment. Keep the fixture
and live score sync running so results enter the database. The detail importer
walks finished fixtures from the start of the selected season, saves verified
provider IDs, and skips complete matches. `--watch` follows the current season
unless `--season` is supplied. It resumes on a timer and honors the provider's
quota pause. API-Football supports groups of up to 20
fixtures on plans that include multi-fixture requests.

The [Premier League analytics workflow](.github/workflows/sync-analytics.yml)
uses `FIXTURE_SYNC_DATABASE_URL` and `HIGHLIGHTLY_API_KEY` from the
`production-sync` GitHub environment. It imports newly finished matches and
retries gaps for fixtures kicked off in the last 72 hours, preserving the
provider quota for recent results. The match details step logs coverage for
each round of the current season and the IDs of fixtures it updated. Run the
importers without `--recent-hours` to backfill older rounds. The twice-daily
player analytics job uses `PITCH_API_KEY` to fill missing events and confirmed
lineups across the current Premier League season. It verifies both starting XIs,
the fixture identity and the final goal counts before storing coverage, with
opaque PitchAPI player IDs preserved for lineup profiles. [PitchAPI events](https://pitchapi.dev/docs/events) ·
[PitchAPI lineups](https://pitchapi.dev/docs/lineups)

The Actions summary shows how many fixtures in each recent round have a final
score, statistics, events and both starting XIs. It links each fixture completed
by the schedule to the run that wrote it.

The web match detail, statistics and events for current fixtures read from the
database. Historical matches can also use verified StatsBomb event data when
their starting teams match the local fixture.

### Recorded Premier League player analytics

Apply migrations before running the importers. Player profiles and Compare use
stored API-Football season snapshots and aggregates from verified match rows.
Compare labels each player's season, source and match coverage. Similar Players
and the positional average use peers in the same season and position with at
least 90 recorded minutes.

Set `HIGHLIGHTLY_API_KEY` in `packages/database/.env.development` or the shell.
The first run previews matching and coverage. Add `--write` to save rows.
Player match imports use existing local fixtures and player mappings. The
API-Football option requires previously linked fixture and player IDs. Use
`--league="Competition Name"` to select another synced competition. After a
provider quota pause, `--missing-only` skips fixtures with appearances already
stored from that source. To revisit a partial fixture import after fixing player
mappings or to refresh saves and goals conceded on existing goalkeeper rows,
omit `--missing-only` and use `--offset=N` to target the batch.

`--current-season --fill-gaps` is the Highlightly batch mode for scheduled runs.
It records how many played appearances matched for both clubs in each fixture
and revisits incomplete box scores. When a player metric is available for only
some matches, the profile and comparison show its match count. Per-90 figures
use the minutes for that metric's matches.

```bash
pnpm db:import-player-matches development --source=highlightly --season=2026 --limit=10
pnpm db:import-player-matches development --source=highlightly --season=2026 --limit=40 --missing-only --write
pnpm db:import-player-matches development --source=api-football --season=2024 --limit=10 --write
```

The player profile can show Opta season totals from a `pl-catalogue` snapshot.
The import checks player name and date of birth, club membership and the
finished fixtures behind each player’s appearance count. The profile shows the
export date and match count with the Opta totals. The local preview uses the
[non-commercial dataset terms](https://github.com/oladeeayo/pl-catalogue#license-and-attribution).
Compare can use Opta rows for the selected clubs and compares them directly when
the competition context, season and export timestamp match.

```bash
pnpm db:import-player-opta development --data=/path/to/pl-catalogue/data/2026-27 --write
```

For historical action heatmaps, download the [Wyscout public dataset](https://doi.org/10.6084/m9.figshare.c.4415000)
and extract the England files. For player shot maps, the importer accepts the
`pl-catalogue` fixtures, players, appearances and shots files. Confirm the
[upstream data terms](https://github.com/oladeeayo/pl-catalogue#license-and-attribution)
before publishing shot data. Both imports match player identities against the
local database and skip records that cannot be resolved uniquely. Use absolute
paths for input files and add `--write` to save the previewed data.

```bash
pnpm db:import-player-pitch development --source=wyscout --players=/data/players.json --fixtures=/data/matches_England.json --events=/data/events_England.json
pnpm db:import-player-pitch development --source=shots --season=2026 --players=/data/players.csv --fixtures=/data/fixtures.csv --appearances=/data/gws/merged_gw.csv --events=/data/shots.csv
```

Add `--match-shot-maps` to the shots import to prepare both player shot locations
and match shot maps from a complete fixture and shots export. The importer then
checks completed status, teams, kickoff, final score and the Understat match ID.
The match route keeps Understat xG as provider xG and shows the data source. A
shot map uses shot locations. An operating-area heatmap needs touch or on-ball
event locations for that player.

For current-season shot and touch data, the Soccer Data importer uses
`api.soccer-data.co` and the server-side `SOCCER_DATA_CO_API_KEY`. The
`SOCCER_DATA_API_KEY` used by `api.soccerdataapi.com` is a separate credential.
SoccerDataAPI provides fixture, lineup and event cross-checks. Its match response
does not contain player box scores or pitch coordinates. The Soccer Data importer
checks competition, season, teams, kickoff and final score before it imports.
Player points are attached only to a unique roster identity at the time of the
fixture. Heatmap match counts come from fixtures with stored touch points.

To cross-check unnamed card recipients from the saved timeline, configure
`SOCCER_DATA_API_KEY` in the selected database environment and run:

```bash
pnpm db:sync-match-details development --source=soccerdataapi-bookings --season=2026 --requests=1 --write
```

The importer reads the [SoccerDataAPI](https://www.soccerdataapi.com/docs/) EPL
season catalogue and verifies the fixture, score, club, card type and compatible
minute. It reconciles already named bookings first and adds only an unambiguous
recipient, retaining the reported source minute. Recipients may be coaching
staff; the timeline labels the source without assigning a player profile.
Two fixture-specific confirmations from public match timelines are documented
in the importer with their source URLs; these require an exact fixture and
provider identity match.

For two fixtures with differing provider shot totals, published match reports
corroborate the selected shot maps: [Stats Perform via SoccerNews, Forest–Spurs](https://www.soccernews.com/de-zerbi-confident-goals-will-come-at-spurs-despite-city-ground-blank/404398/)
and [StatsBench, Ipswich–Newcastle](https://blog.statsbench.com/ipswich-town-vs-newcastle-united-prediction-props-2026-12-12/).
The match statistics select these totals only when the fixture fingerprint and
shot-map counts agree, and display the original provider total separately.

```bash
pnpm db:import-soccer-data development --season=2026 --match=560677 --touches --requests=12
```

The command previews by default. For writes, apply the analytics migration
before using `--write`. Use `--matchday=N` for one round, or omit both fixture
filters to prioritize recent fixtures across the season. The default budget is
45 requests at a 6.7-second interval for the [Soccer Data Free plan](https://soccer-data.co/pricing).
A match touch map uses one request per player in addition to the fixture, player
stats and shot map requests.
Use `--missing-shot-maps` to backfill fixtures missing a verified shot map in the
imported data. This skips maps already verified from either provider.
Add `--shot-maps-only` to spend the request budget on match shot maps. A later
box score import links the saved shots to verified player identities without
fetching the shot map again.
Use `--skip-shot-maps` when backfilling player stats for fixtures with verified
shot maps from another provider. Saved Soccer Data shots still link to players
as box scores arrive.
Use `--missing-box-scores` to select fixtures with no verified player box score.
Omit this option to retry previously imported box scores with unresolved players.
Use `--current-season --fill-gaps` to resume missing box scores and shot maps
and retry unresolved appearances after 24 hours. Verified shot maps and complete
box scores are reused. Use `--retry-incomplete` to retry incomplete fixtures immediately after an identity correction.

PitchAPI provides player action heatmaps for a whole fixture in one request on
its free plan. Set `PITCH_API_KEY` in `packages/database/.env.development` and
apply the database migrations before writing heatmaps.

```bash
pnpm db:import-pitch-api development --season=2026 --write
```

Omit `--write` to preview an import. Use `--match=ID` or `--limit=N` to check a
sample. Reruns resume from the fixtures with missing grids. Use `--refresh` to
recheck previously imported fixtures. The import verifies the league, season,
teams, kickoff, final score and roster identity. It stores the action count for
each cell in the player's attacking frame. Player Profile displays the source,
number of matches and total actions. [PitchAPI heatmaps](https://pitchapi.dev/docs/matches) ·
[PitchAPI terms](https://pitchapi.dev/terms)

Players absent from the Football-data roster can be registered with a local
numeric profile ID and a verified opaque PitchAPI player ID. The importer
requires a checked match, confirmed lineup, and matching player reference
record. A shortened duplicate provider ID is linked only when both reference
profiles agree on the shirt number, country and position for the same fixture.
Existing profile links, match data and heatmaps retain their local IDs when a
matching Football-data roster ID becomes available. [PitchAPI player records](https://pitchapi.dev/docs/teams-players)

Current-season passing networks, team tactical metrics and shot maps can also
be imported from PitchAPI after final scores are recorded.

```bash
pnpm db:import-pitch-api-analytics development --season=2026 --requests=600 --write
```

The importer verifies the competition, season, teams, kickoff and final score.
Passing networks cover the period through each team's first substitution and
use the provider's inferred recipients and recorded pass origins. Connections
with unavailable locations remain listed by player and count. Shot maps retain
each source's original records and use verified alternative coverage when it
improves completeness. Own goals without a corresponding attacking shot remain
in the timeline. The API also exposes the provider's independently reported
team shot counts when they differ from the shot map. [PitchAPI advanced analytics](https://pitchapi.dev/docs/advanced) ·
[PitchAPI shots](https://pitchapi.dev/docs/shots) · [PitchAPI terms](https://pitchapi.dev/terms)

To enable live timelines and quicker post-match shot maps, set the server-only
`PITCH_API_KEY` and a dedicated `PITCH_MATCH_SYNC_SECRET` of at least 32
characters on the web deployment. In Supabase Vault, set
`pitch_match_worker_url` to the HTTPS `/api/internal/pitch-match-refresh`
endpoint and `pitch_match_worker_secret` to the same secret. Apply the database
migration before enabling the [30-second schedule](supabase/schedule-pitch-match-refresh.sql.example).
One server refresh supplies the event timeline and shot counts for all viewers.
After full time, the worker checks for missing verified events and coordinates
every 90 seconds during the six-hour kickoff window. The regular imports still
backfill older fixtures. [PitchAPI Live](https://pitchapi.dev/docs/live)

The analytics workflow runs Soccer Data and PitchAPI at 01:07 and 13:07 UTC,
using `--current-season --fill-gaps` with a budget of 22 Soccer Data and 200
PitchAPI heatmap requests per run, followed by up to 300 PitchAPI tactical and
shot-coverage requests. It requires `SOCCER_DATA_CO_API_KEY` and
`PITCH_API_KEY` in the `production-sync` GitHub environment. Partial imports
are retried across runs, and provider identity conflicts remain unresolved.

Premier League fixture predictions and season simulations share a Poisson
model with a 365-day half-life and a six-match prior. The model uses
[OpenFootball results](https://github.com/openfootball/football.json) from
2018/19 through 2025/26 (CC0), supplemented by recorded results before the
prediction day. The bundled archive records the input file hashes. Regenerate
it with `node tools/build-openfootball-history.mjs /path/to/football.json`.

---

## Authentication and service access

Email/password sign-in uses a NextAuth v4 encrypted session cookie. The browser
sends the HttpOnly, SameSite=Lax cookie on same-origin calls. HTTPS deployments
enable Secure cookies. NextAuth renews its session cookie on session requests
within an eight-hour rolling window and PostgreSQL enforces a seven-day absolute
limit. Sign-out revokes the server-side session. The login does not issue a
separate OAuth access token or refresh token. Existing cookies from releases
without a server-side session ID require a fresh sign-in.

Invalid email and password attempts share the same credentials error. Login
limits are enforced atomically in PostgreSQL for 15-minute windows (five per
email, 30 per trusted IP, or a shared fallback if there is no trusted IP).
New passwords use Argon2id after rollout. Existing bcrypt credentials accept up to 72 UTF-8 bytes and upgrade after a successful sign-in. Vercel provides the trusted
IP. For self-hosting, enable `AUTH_TRUST_PROXY_IP=true` after configuring ingress
to overwrite `X-Real-IP` with the actual client IP and blocking direct access to
the Next.js listener.

Use the deployment's own HTTPS origin in `NEXTAUTH_URL`, including previews that
accept sign-ins. The browser API is same-origin and writes require that Origin
header. Public match and player data remain available. The season forecast
requires sign-in, and operational platform stats require the database `ADMIN`
role. Personal dashboard, favorite, prediction and push records are scoped to the
signed-in account.

### Admin authenticator

Apply the Admin MFA migration before deploying the web app. Configure a dedicated
`ADMIN_MFA_KEY` for the web server and the operator terminal. `openssl rand -hex 32`
generates a key. Store it as a server secret and keep the same value for both
environments within that deployment.

With `DATABASE_URL` set to the migration-owner connection, provision an
email-verified `ADMIN` from a private terminal:

```bash
pnpm --filter @app/database exec tsx scripts/provision-admin-mfa.ts admin@example.com
```

Add the private setup key to an authenticator app. Open `/admin` after signing in
and enter the current six-digit code. Admin access lasts five minutes per
session. Use `--replace` to enroll a replacement device. Provisioning and
replacement revoke existing sessions for that account.

### Legacy self-hosted services

For legacy self-hosted services, configure `WEB_APP_URL` in Fastify and
`NEXT_PUBLIC_APP_URL` in realtime with the exact web origin. Socket.IO clients
can subscribe to updates, and score changes use the service endpoints.
Fastify score writes require `Authorization: Bearer <LIVE_SCORE_WRITE_SECRET>`
on a server-to-server request. Configure this optional secret only if you
use those writes. Realtime broadcasting uses a separate `INTERNAL_SERVICE_SECRET`.
Keep both values outside client configuration, and use a Supabase publishable
or anon key for the browser.

---

## Dashboard, exports, and Web Push

Sign in at `/dashboard`, follow a club from its team page, and save a result
prediction on a match page before kickoff. The dashboard lists upcoming matches
for followed clubs and the latest saved predictions for the signed-in account.
New verified accounts start with 5 Stars. Users may predict for free or stake
1 Star. A correct staked prediction returns the stake plus 1 Star, and an
incorrect prediction loses the stake. Free predictions are still scored and
have no effect on the balance. Administrators can grant more Stars. The
`/dashboard/predictions` page shows the full prediction and Star activity history.
Download CSV or PDF from the standings or from the detailed statistics on a
player profile. The language control in the header persists English or Vietnamese
for the browser. Some existing chart annotations and generated reports are in
English.

The app registers its service worker in production. Supported browsers display
**Install app** in the header. The worker caches recently visited public pages
and data for offline access. Personal dashboard data, auth endpoints, and live
scores are fetched from the network.

To enable goal and final-score push notifications:

1. Apply Prisma migrations with `pnpm apply:dev` locally or deploy from `main`
   for production. The score
   trigger creates queued notifications for browsers subscribed by users who follow
   either club.
2. Run `pnpm --filter @app/database exec web-push generate-vapid-keys`. Set
   `VAPID_SUBJECT`, `VAPID_PUBLIC_KEY`, and `VAPID_PRIVATE_KEY` on the web server
   for Supabase deployments or on the database sync worker for self-hosted delivery.
   The web server also needs `VAPID_PUBLIC_KEY` in the self-hosted setup.
3. For Supabase, set a shared random `PUSH_DISPATCH_SECRET` of at least 32 characters
   in the web server and the `sync-live` Edge Function. Set `PUSH_DISPATCH_URL` in
   the Edge Function to the absolute web URL ending in `/api/internal/push`.
   Redeploy the Edge Function so the existing cron invokes delivery after each sync.
   The self-hosted `db:sync-live:watch` worker dispatches directly.
4. Open the app over HTTPS, follow a club, then opt in from the dashboard on each
   device that should receive alerts. On iOS, open the app after adding it to the
   Home Screen.

Keep the same VAPID key pair across releases. Push is bound to the browser's signed-in
session. Enable it again after signing in or when moving an existing subscription to a
new session. Sign-out and password reset revoke subscriptions for the affected sessions.
Signing out from the dashboard also clears score notifications already shown on
that browser. The service worker checks the active session before displaying a
score notification or opening its match. Score notifications received while the
browser is offline are skipped.
Legacy analytics without recorded provenance display an unverified source label.
New imports may use `PlayerStats.dataSource` and `MatchEvent.analyticsSource` to
record `REAL` or `GENERATED` when the source is known.

---

## Match comments, AI insights, and xG

Apply the database migration with `pnpm apply:dev` locally or deploy from `main`
for production. Match
comments are public to read. Signed-in users can post and delete their own
comments. Administrators can also remove comments. Use **Copy prediction link**
on the match page or dashboard to share a pick without including your account
details.

Match previews and reviews display a summary of verified fixtures, form and
statistics when no inference provider is configured. For optional AI previews and reviews,
set `MATCH_INSIGHTS_HF_TOKEN` to a token
with Inference Providers access and set `MATCH_INSIGHTS_MODEL` to a chat model
available to that account. Opening an eligible match page while signed in
automatically requests a missing insight in the selected language. Existing
insights are public to read. The service uses fixture results and recorded
statistics, caches completed generations, and admits at most 50 generation
requests per UTC day across the deployment.
See [Hugging Face Chat Completion](https://huggingface.co/docs/inference-providers/tasks/chat-completion).

The shot map estimates xG with a logistic model using shot distance, goal angle,
body part, shot context, and pre-match form for both teams. Form uses up to five
recorded matches in the same competition season over the previous 60 days.
Recent results carry more weight, and only fixtures dated before the match
contribute to the averages for points, goals scored, and goals conceded.

The model trained on 16,302 shots from 635 matches across 18 competitions and
55 seasons. The sample covers all domestic competitions and World Cups in the
pinned StatsBomb Open Data snapshot, with up to 20 matches per competition
season. Coverage is historical and varies by competition. On 4,132 shots held
out chronologically within each competition, Brier score was 0.08907 with form,
0.08925 using shot features alone, and 0.10508 for a constant goal rate.
[`xg-model.json`](apps/web/src/models/xg-model.json) records the source revision,
coverage by competition, and validation metrics.

Download the pinned [StatsBomb Open Data](https://github.com/hudl/open-data)
sample and retrain, or use a local checkout.

```bash
node tools/train-xg.mjs --download /tmp/football-xg
node tools/train-xg.mjs /path/to/open-data/data
```

`GET /api/matches/{id}/shots` reports the prior match count for each team through
`form` and indicates which shots use it via `usesForm`. The model uses shot
features alone when neither team has recorded form. The API preserves provider
xG separately. Shootouts are excluded, and modeled xG requires valid StatsBomb
coordinates.

---

## 🧪 Validation

Run these checks from the repository root before submitting changes:

```bash
pnpm db:generate
pnpm check
pnpm build
```

`pnpm test` runs Jest unit, route and component tests. The
[GitHub CI workflow](.github/workflows/ci.yml) also runs the PostgreSQL smoke suite and Playwright browser tests,
checks the migrated schema and Edge Function, and publishes TypeScript coverage.
See [QA & Testing](TESTING.md) for local setup, browser profiles and test cases.
Use `pnpm test:coverage` to generate a report locally. The coverage scope includes
TypeScript and TSX under the apps' and packages' `src` directories.

Use `GET /api/health` to check that the web process responds, and
`GET /api/health/ready` to check database connectivity. Readiness returns 503
if the database probe fails or exceeds two seconds. Web request errors and
failed readiness probes emit JSON events in the deployment logs.

---

## ⚠️ Known Limitations

- The Live worker updates known matches. The separate fixture and standings job
  imports new Premier League matches.
- Live-score freshness depends on the scheduled job and the availability and
  rate limits of football-data.org, Supabase Edge Functions, and Realtime.
- Readiness checks PostgreSQL. Scheduled sync and upstream provider health
  have separate logs.
- The Fastify API and standalone Socket.IO server are retained for local or
  self-hosted use and are not part of the current Vercel production deployment.
- Supabase Free projects may pause after a period of inactivity.

## Account data requests

The [account data page](apps/web/src/app/privacy/page.tsx) describes the data the
site keeps and how to request account deletion. Accounts are retained until
their owner asks for deletion. Verify control of the account's confirmed email
before acting on a request. Resolve legacy identity collisions and remove any
administrator access through the existing operator process first.

From a private operator environment, set `DATABASE_URL` to the app schema
owner connection for the intended deployment. Run a dry run with the verified
user ID, then add `--apply` for the same ID when the request is confirmed.

```bash
pnpm --filter @app/database exec tsx scripts/remove-verified-account.ts <user-id>
pnpm --filter @app/database exec tsx scripts/remove-verified-account.ts <user-id> --apply
```

The command removes the account and its dependent records from the active
database. Keep backup expiry and restore handling in the operator's retention
process. Reapply completed account deletions before a restored backup serves
users again.

---

## 📄 License

Copyright © 2026 phucnguyne. The project's source code is licensed under
[PolyForm Noncommercial 1.0.0](LICENSE). It permits use, modification and sharing
for noncommercial purposes under its terms. Contact the project owner for
commercial permission.

Football data follows the terms of its respective providers. See
[PitchAPI](https://pitchapi.dev/terms), [Soccer Data](https://soccer-data.co/terms#using-the-data)
and [pl-catalogue](https://github.com/oladeeayo/pl-catalogue#license-and-attribution)
for the applicable publication, redistribution and attribution terms.

---

## 🤝 Contributing

1. Fork the repo
2. Create a feature branch: `git checkout -b feat/my-feature`
3. Commit: `git commit -m "feat: add my feature"`
4. Push: `git push origin feat/my-feature`
5. Open a Pull Request

---

<div align="center">
  Built with ⚽ and lots of ☕
</div>
