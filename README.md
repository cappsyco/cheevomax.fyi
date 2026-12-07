# Cheevomax

[![CI](https://github.com/cappsyco/cheevomax.fyi/actions/workflows/ci.yml/badge.svg)](https://github.com/cappsyco/cheevomax.fyi/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

Cheevomax is a self-hosted Steam achievement tracker. It scores achievement
difficulty on one global scale, so a 15% unlock in a niche game and a 15%
unlock in a blockbuster can be compared honestly.

Steam exposes per-game unlock percentages but nothing that says "this
achievement is hard". Cheevomax collects a corpus of global achievement
percentages, normalises each achievement against that corpus, and adds a small
text-based prior for wording that signals difficulty. The result is a 0–100
difficulty score and a Bronze/Silver/Gold/Diamond tier that mean the same thing
in every game.

## Features

- **Cross-game difficulty scores** with versioned evidence for every score.
- **Library dashboard** with completion, playtime, difficulty breakdown, and
  sortable achievement lists.
- **Quick wins** — locked achievements that are common within their game and
  unlikely to be hard.
- **Next 100** — a personalised, scored backlog of locked achievements.
- **Discover** — tag- and taste-based recommendations for games you do not own,
  with per-game and per-source blacklists.
- **Corpus collector** that snapshots Steam global percentages over time and
  rescoring on each tick.
- **Privacy-aware Steam login**: Steam OpenID, database-backed sessions, account
  export and deletion.
- **MySQL/MariaDB** storage with checked-in migrations.

## Architecture

| Path | Purpose |
| --- | --- |
| `apps/web` | React 19 + Vite + Tailwind SPA |
| `apps/api` | Fastify API, Steam OpenID, library sync, serves the built SPA |
| `apps/collector` | Cron-style worker that crawls Steam and rescores the corpus |
| `packages/shared` | Drizzle schema, Steam clients, scoring, recommendations, config |

The web app talks only to the API. The API reads and writes MySQL and calls
Steam. The collector is a separate process that shares the database and the
shared Steam clients. See [docs/architecture.md](docs/architecture.md) for the
request flow, collector tick, and data model.

## Prerequisites

- Node.js >= 22.14
- pnpm 9.15.9 (`corepack enable && corepack prepare pnpm@9.15.9 --activate`)
- MySQL 8 or MariaDB 10.6+, locally or remote
- A [Steam Web API key](https://steamcommunity.com/dev/apikey)

`docker compose up -d db` starts a throwaway MariaDB using
[`compose.yaml`](compose.yaml). The credentials match `.env.example`.

## Quick start

```bash
git clone https://github.com/cappsyco/cheevomax.fyi.git
cd cheevomax.fyi
pnpm install
cp .env.example .env
```

Edit `.env`:

- set `STEAM_API_KEY`,
- set `SESSION_SECRET` to a random value of at least 16 characters
  (`openssl rand -hex 32`),
- adjust `MYSQL_*` if you are not using the compose database.

Start the API and web app in separate terminals:

```bash
pnpm dev:api    # http://localhost:3000
pnpm dev:web    # http://localhost:5173 — open this one
```

Vite proxies `/api`, `/auth`, and `/health` to the API. The API applies pending
migrations on startup and serves `apps/web/dist` if it exists.

### Devcontainer

Open the repository in VS Code or Cursor and choose **Reopen in Container**, or
run:

```bash
npx @devcontainers/cli up --workspace-folder .
npx @devcontainers/cli exec --workspace-folder . -- bash -lc "pnpm typecheck"
```

The container includes Node 22 and pnpm. It does not start a database. Start
MariaDB on the host with `docker compose up -d db`, then set
`MYSQL_HOST=host.docker.internal` in `.env`; the container maps that name to the
host. Alternatively, point `MYSQL_*` at an existing server.

### First collector run

The web app can log in and import a library without the collector, but global
percentages and scores stay empty until the collector has crawled some games.

```bash
pnpm seed       # bootstrap the crawl queue from SteamSpy
pnpm tick       # run one bounded collector pass
pnpm stats      # summarise what has been collected
```

`pnpm tick` is safe to repeat and safe to run from cron: a lock file prevents
overlapping runs, and each tick is bounded by `TICK_BUDGET` Steam API calls.

## Environment

Every setting and its default is documented in [`.env.example`](.env.example).
The ones you normally need are:

| Variable | Purpose |
| --- | --- |
| `STEAM_API_KEY` | Steam Web API key. Required for profile, library, and achievement calls. |
| `SESSION_SECRET` | Signs session cookies. Required by the API; >= 16 characters. |
| `MYSQL_HOST` / `MYSQL_PORT` | Database address. Default `127.0.0.1:3306`. |
| `MYSQL_DATABASE` / `MYSQL_USER` / `MYSQL_PASSWORD` | Database credentials. |
| `WEB_ORIGIN` | Where the web app runs. Used for post-login redirects and cookie `Secure`. |
| `PUBLIC_API_URL` | Public API origin. Used to build the Steam OpenID return URL. |
| `PORT` | API port. Default `3000`. |
| `TICK_BUDGET` | Maximum Steam calls per collector tick. Default `100`. |
| `COLLECTOR_LOCK_PATH` | Lock file for overlapping ticks. Default `./data/collector.lock`. |

`WEB_ORIGIN` and `PUBLIC_API_URL` must be the origins users actually visit.
Steam redirects the browser to `${PUBLIC_API_URL}/auth/steam/return`, so a
mismatch breaks login.

## Commands

| Command | What it does |
| --- | --- |
| `pnpm dev:api` | API with watch mode |
| `pnpm dev:web` | Vite dev server |
| `pnpm dev:collector` | Collector tick in watch mode |
| `pnpm build` | Typecheck and build the web app into `apps/web/dist` |
| `pnpm typecheck` | Typecheck every workspace package |
| `pnpm lint` | Biome lint + format check |
| `pnpm lint:fix` | Apply Biome fixes |
| `pnpm test` | Collector and API unit tests |
| `pnpm check` | `typecheck` + `lint` + `test` |
| `pnpm db:generate` | Generate a Drizzle migration after a schema change |

Collector maintenance commands:

| Command | What it does |
| --- | --- |
| `pnpm seed` | Seed `crawl_queue` from SteamSpy |
| `pnpm tick` | Run one crawl/scoring pass |
| `pnpm stats` | Print corpus and queue statistics |
| `pnpm rescore` | Recompute scores for the whole corpus |
| `pnpm schema` | Fetch missing achievement schemas |
| `pnpm community` | Backfill hidden-achievement descriptions |
| `pnpm store` | Resolve missing store metadata and header art |
| `pnpm owners` | Refresh SteamSpy owner bands |
| `pnpm backfill` | Backfill percentage history |
| `pnpm crawl-all` | Queue every known game for crawling |
| `pnpm prune-games` | Detect and remove games with no achievements |

## Testing

```bash
pnpm typecheck
pnpm lint
pnpm test
pnpm build
```

`pnpm test` runs the collector and API suites with Node's test runner through
`tsx`. Tests are colocated with the code as `*.test.ts`. The web app has no test
suite yet; its typecheck and production build run as part of `pnpm build`.

There is no test database. Tests cover pure helpers, validation, rate limiting,
OpenID verification, and Steam client error handling; database-backed routes
are exercised manually through the app.

## Database and migrations

The schema lives in `packages/shared/src/db/schema.ts`. Migrations are in
`packages/shared/drizzle-mysql/` and are generated, not hand-written:

```bash
pnpm db:generate
```

Commit the generated SQL and the accompanying `meta/` files together. Do not
edit a migration that has already been applied; add a new one. `openDb()` applies
pending migrations at startup, so both the API and collector need a database
user that can create and alter tables.

## Scoring

The score pipeline is documented in [docs/scoring.md](docs/scoring.md):

1. conditional rarity within a game,
2. participation re-anchoring against the corpus,
3. a percentile anchor across all collected achievements,
4. a bounded NLP nudge from achievement wording,
5. fixed tier bands.

The design rationale and signal catalogue are in
[docs/data_sources_and_signals.md](docs/data_sources_and_signals.md) and
[docs/decisions.md](docs/decisions.md).

## Deployment

Build the web app, run `server.mjs` with production environment variables, and
schedule `collector.mjs tick` from cron. A generic guide and a cPanel example
live in [docs/deployment.md](docs/deployment.md).

## Data and attribution

Cheevomax uses the Steam Web API, Steam store and community pages, and SteamSpy
owner estimates. It is not affiliated with or endorsed by Valve, Steam, or
SteamSpy. Steam and the Steam logo are trademarks of Valve Corporation. Games,
achievement names, icons, and store art belong to their respective owners.

The repository contains code only. Collected Steam data, databases, and `.env`
files are not part of the project and must not be committed.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). For security issues, follow
[SECURITY.md](SECURITY.md) instead of opening a public issue. This project
follows the [Contributor Covenant](CODE_OF_CONDUCT.md).

## License

[MIT](LICENSE)
