# Cheevomax

Steam achievement tracker that scores achievement difficulty beyond raw unlock percentages.

## Docs

- `docs/project_spec.md` — original specification (scoring/API/schema sections partially superseded; see notes inline)
- `docs/data_sources_and_signals.md` — signal catalogue, single global scoring metric, schema, build order (authoritative)
- `docs/decisions.md` — ADR-lite decisions log (stack, hosting, SQLite, runtime, API policy, metric, spike verdict)
- `docs/implementation_guidance.md` — practical next steps, pitfalls, spike results

## Stack (summary)

TypeScript monorepo (pnpm): Fastify API + React/Vite web + cron-tick collector, SQLite via Drizzle. Node 22 LTS. Deployed to Krystal shared hosting. Official Valve Web API only.

## Development (devcontainer)

Everything runs inside the devcontainer — do not build on the host (native modules need the container's toolchain).

Open the project in VS Code / Cursor and "Reopen in Container", or from a terminal:

```bash
npx @devcontainers/cli up --workspace-folder .
npx @devcontainers/cli exec --workspace-folder . -- bash -lc "pnpm typecheck"
```

Inside the container:

```bash
pnpm install          # run automatically on first create
cp .env.example .env  # then set STEAM_API_KEY + SESSION_SECRET (see below)
pnpm typecheck        # typecheck all packages
pnpm db:generate      # regenerate SQLite migrations after schema changes

pnpm seed             # bootstrap the crawl queue from SteamSpy
pnpm tick             # run one collector pass (crawl due games)
pnpm stats            # summarise collected data
```

## Web app (Week 1)

Two processes: the API and the Vite dev server. The dev server proxies `/api`,
`/auth` and `/health` to the API, so open the web app on **:5173**.

```bash
# terminal 1
pnpm dev:api     # Fastify on :3000

# terminal 2
pnpm dev:web     # Vite on :5173 — open http://localhost:5173
```

Requires in `.env`:
- `STEAM_API_KEY` — https://steamcommunity.com/dev/apikey (profile, owned games, achievements)
- `SESSION_SECRET` — any random string >=16 chars (e.g. `openssl rand -hex 32`)

Notes:
- Steam OpenID returns the browser to `PUBLIC_API_URL/auth/steam/return`; for
  local dev this is `http://localhost:3000`. Steam accepts `localhost` for dev;
  in production set `PUBLIC_API_URL` to the real `https://` URL.
- Login → "Sync library" imports owned games (playtime) and, for the most-played
  titles, per-achievement completion (capped by `LIBRARY_SYNC_LIMIT`). Games the
  collector has confirmed have no achievements are excluded from the library.
  Run `pnpm prune-games` to classify existing no-achievement games and drop their
  stored library rows.
- Production static serving of the built web app from the API is not wired up yet.

## Deployment

`.forgejo/workflows/deploy.yml` builds `apps/web` and uploads its `dist/` files
over SFTP whenever a commit is pushed to `main` (or when manually started).
It runs on a Forgejo Actions runner tagged `Main`. Configure these repository
secrets in Forgejo before enabling deployments:

- `SFTP_HOST` — SSH/SFTP server hostname
- `SFTP_PORT` — port number (optional; defaults to `22`)
- `SFTP_USERNAME` — SFTP account name
- `SFTP_PRIVATE_KEY` — private key for that account, including its header/footer lines
- `SFTP_KNOWN_HOSTS` — pinned SSH host-key line(s) for the server
- `SFTP_REMOTE_PATH` — destination directory relative to the SFTP account's starting directory

The SFTP account needs SSH-key authentication and write access to the destination
directory, which must already exist. SFTP paths are relative to the account's
starting directory; do not use the server's filesystem path with a leading `/`.
For example, a cPanel account may use `domains/cheevomax.fyi/public_html`, but
confirm the actual path by checking the SFTP account's starting directory and
listing its contents. Pin the server host key in `SFTP_KNOWN_HOSTS`; the workflow
rejects unknown or changed host keys. The workflow creates subdirectories as
needed. This deploys only the static frontend; it does not deploy or restart
the Fastify API. The production web host must route `/api`, `/auth`, and
`/health` to the API, which is not currently configured by this project.

## Collector

`apps/collector` snapshots global achievement percentages (signal S2). It is designed to run from cron on shared hosting: each invocation acquires a lock, crawls due games within a budget, reschedules them by volatility, and exits. See `docs/data_sources_and_signals.md` Section 6 for the build order.
