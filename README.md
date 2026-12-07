# Cheevomax

Steam achievement tracker that scores achievement difficulty beyond raw unlock percentages.

## Docs

- `docs/project_spec.md` — original specification (scoring/API/schema sections partially superseded; see notes inline)
- `docs/data_sources_and_signals.md` — signal catalogue, single global scoring metric, schema, build order (authoritative)
- `docs/decisions.md` — ADR-lite decisions log (stack, hosting, MySQL, runtime, API policy, metric, spike verdict)
- `docs/implementation_guidance.md` — practical next steps, pitfalls, spike results

## Stack (summary)

TypeScript monorepo (pnpm): Fastify API + React/Vite web + cron-tick collector, MySQL/MariaDB via Drizzle. Node 22 LTS. Deployed to Krystal shared hosting. Official Valve Web API only.

## Development (devcontainer)

Everything runs inside the devcontainer. Configure the MySQL connection in `.env` before starting the API or collector.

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
pnpm db:generate      # regenerate MySQL migrations after schema changes

pnpm seed             # bootstrap the crawl queue from SteamSpy
pnpm tick             # run one collector pass (crawl due games)
pnpm stats            # summarise collected data
```

## Web app (Week 1)

Two processes: the API and the Vite dev server. The dev server proxies `/api`,
`/auth` and `/health` to the API, so open the web app on **:5173**.
The achievement list has its own `/achievements` URL and supports browser
back/forward navigation like game detail views.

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
- Login → "Sync library" imports owned games (playtime) and fetches
  per-achievement completion for every owned game not known to lack achievements.
  It processes games in `LIBRARY_SYNC_BATCH_SIZE` batches (default `8`) and
  shows progress while running; an unfinished job and its progress survive page
  refreshes and can be resumed. Games the collector has confirmed have no
  achievements are excluded. Library sync also pulls Steam's game achievement
  schema for names, descriptions, and icons, plus the Store API's current
  header-image URL (including hashed asset paths used by newer games). The
  collector separately supplies global percentages and corpus difficulty
  scores.
  Run `pnpm prune-games` to classify existing no-achievement games and drop their
  stored library rows.
  By default a sync is a delta: it only re-checks games whose playtime changed,
  are new to the library, or were last checked more than 7 days ago. Pass
  `?mode=full` to `POST /api/library/sync` to re-check every owned game. A single
  game can be refreshed with `POST /api/library/games/:appid/refresh` (the
  "Refresh unlocks" button on the game page).
## Deployment

`.forgejo/workflows/deploy.yml` builds the web app and uploads the web build and
API source over SFTP on pushes to `main` (or manual runs on `main`). The
Fastify API serves the built frontend, so configure the cPanel Node app to own
the domain root. Configure these Forgejo repository secrets:

- `SFTP_HOST` — SSH/SFTP server hostname
- `SFTP_PORT` — SSH/SFTP port (optional; defaults to `22`)
- `SFTP_USERNAME` — SFTP account name
- `SFTP_PRIVATE_KEY` — private key for that account, including its header/footer lines
- `SFTP_KNOWN_HOSTS` — pinned SSH host-key line(s) for the server
- `SFTP_APP_REMOTE_PATH` — application root relative to the SFTP account's starting directory

The application-root directory must already exist and be writable by the
SFTP account. Paths are relative to the account's starting directory, not
absolute server paths. The workflow restarts the cPanel Passenger app by
updating `tmp/restart.txt`.

### One-time cPanel setup

1. In cPanel **Setup Node.js App**, select Node.js 22, set the application URL
   to the `cheevomax.fyi` domain at the root URI (`/`), set the application root
   to the server directory deployed by `SFTP_APP_REMOTE_PATH`, and set the
   startup file to `server.mjs`. Keep the application root outside the public
   document root if possible.
2. In **MySQL Database Wizard**, create a database and a dedicated database
   user, then grant that user all privileges on the database. Note the full
   database name, username, and the database host shown by cPanel; account
   prefixes are often included in the database and username.
3. Add these environment variables in the Node.js App settings:
   - `MYSQL_HOST` — the database host shown in cPanel (often `localhost`)
   - `MYSQL_PORT=3306`
   - `MYSQL_DATABASE` — the full cPanel database name
   - `MYSQL_USER` — the full cPanel database username
   - `MYSQL_PASSWORD` — the password for that MySQL user
   - `COLLECTOR_LOCK_PATH` — an absolute writable path, e.g.
     `/home/CPANEL_USER/cheevomax-data/collector.lock`
   - `NODE_ENV=production`
   - `SESSION_SECRET` — generate a private random value of at least 16 characters
   - `STEAM_API_KEY` — your Valve Web API key
   - `WEB_ORIGIN=https://cheevomax.fyi`
   - `PUBLIC_API_URL=https://cheevomax.fyi`
   Do not set `PORT` manually; Passenger supplies it.
   Enter the database password directly in cPanel; do not put it in the
   repository or send it in chat.
   In production, HTTP requests are redirected to HTTPS using
   `PUBLIC_API_URL`; local development is not redirected.
4. Save the app, then use cPanel Terminal. Activate the Node environment using
   the command shown on the Node.js App page, `cd` to the application root, and
   run:

   ```sh
   npx --yes pnpm@9.15.9 install --prod --frozen-lockfile
   ```

   `npx` runs the pinned pnpm version without Corepack, which may not be
   available in cPanel's Node environment. This database driver does not need
   native compilation, and application startup applies the bundled MySQL
   migrations (so the database user must have schema-creation privileges).
5. Restart the Node.js application in cPanel. Confirm
   `https://cheevomax.fyi/health` returns `{"ok":true}` and the homepage shows
   the Cheevomax login screen when logged out.

After the first setup, workflow deployments upload code/build files and trigger
Passenger to restart. If a future change modifies package manifests or
`pnpm-lock.yaml`, run `npx --yes pnpm@9.15.9 install --prod --frozen-lockfile`
again in the application root before or after that deployment. There is no
automatic import from the former local SQLite database; any SQLite data remains
untouched and the MySQL database starts with a fresh schema.

## Collector

`apps/collector` snapshots global achievement percentages, fetches achievement
names/descriptions/icons, and computes scores. It must run separately from the
web API; library sync only imports the user's games and unlock state. The
deployment workflow uploads the collector source so it can run as a cPanel
cron job.

In cPanel **Cron Jobs**, schedule a tick every 10 minutes. The repository root
ships `collector.mjs`, which boots the collector the same way `server.mjs`
boots the API, so cron only needs the application's Node binary — no pnpm or
npx on the host:

```sh
cd /home/CPANEL_USER/nodejs/cheevomax && ~/nodevenv/nodejs/CPANEL_APP/22/bin/node collector.mjs tick >> collector.log 2>&1
```

Use the Node environment activation command shown on the **Setup Node.js App**
page if the binary path differs. Ensure the cron process receives the same
`MYSQL_*`, `STEAM_API_KEY`, `TICK_BUDGET`, and `COLLECTOR_LOCK_PATH` values as
the API; cPanel's Node app environment variables are not necessarily inherited
by cron. A private `.env` in the application root is also read by the app and
collector (keep it out of version control and restrict its permissions).
Maintenance commands use the same entry point, e.g.
`node collector.mjs rescore`. The lock file makes overlapping ticks safe, so a
long run simply skips the next cron invocation.

The tick crawls due games within `TICK_BUDGET`, fetching schema on the first
successful crawl and rescoring the corpus. The API's `user_achievements` table
holds personal unlock state; `achievement_stats` holds names, descriptions,
global percentages, and scores. A game appears fully populated only after the
collector has crawled it successfully. See `docs/data_sources_and_signals.md`
Section 6 for the collector design.
