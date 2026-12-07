# Deployment

Cheevomax is two long-running pieces (the web/API process and a database) plus
one scheduled job (the collector). Any host that can run Node 22 and MySQL or
MariaDB can run it.

## What production needs

| Component | Requirement |
| --- | --- |
| Web + API | Node.js >= 22.14, a writable working directory |
| Database | MySQL 8 or MariaDB 10.6+ |
| Collector | A cron-like scheduler that can run a command every ~10 minutes |
| Steam | A [Steam Web API key](https://steamcommunity.com/dev/apikey) |
| TLS | Terminate HTTPS at a reverse proxy or the platform |

The API serves the built SPA from `apps/web/dist`, so one process and one origin
are enough. A reverse proxy is still recommended for TLS and compression.

## Build

```bash
pnpm install --frozen-lockfile
pnpm build
```

This writes `apps/web/dist`. The API and collector run TypeScript directly
through `tsx`, so there is no separate server compile step.

## Run

```bash
NODE_ENV=production \
SESSION_SECRET="$(openssl rand -hex 32)" \
STEAM_API_KEY="..." \
WEB_ORIGIN=https://example.com \
PUBLIC_API_URL=https://example.com \
node server.mjs
```

`server.mjs` is a thin launcher around `apps/api/src/index.ts`. The API:

- listens on `PORT` (default `3000`),
- applies pending Drizzle migrations on startup,
- serves `apps/web/dist` when it exists,
- redirects HTTP to HTTPS when `PUBLIC_API_URL` is HTTPS and the request is not.

Put the process behind a supervisor (systemd, Docker, the platform's process
manager) so it restarts on failure.

## Environment

At minimum, production needs `STEAM_API_KEY`, `SESSION_SECRET`, and the
`MYSQL_*` values. See [`.env.example`](../.env.example) for every variable and
its default.

| Variable | Required | Purpose |
| --- | --- | --- |
| `STEAM_API_KEY` | yes | Steam Web API access |
| `SESSION_SECRET` | yes | Signs session cookies; >= 16 characters |
| `MYSQL_HOST` | yes | Database host |
| `MYSQL_PORT` | no | Default `3306` |
| `MYSQL_DATABASE` | yes | Database name |
| `MYSQL_USER` | yes | Database user |
| `MYSQL_PASSWORD` | yes | Database password |
| `WEB_ORIGIN` | yes | Public web origin; used for post-login redirects and cookie `Secure` |
| `PUBLIC_API_URL` | yes | Public API origin; used for the Steam OpenID `return_to` |
| `PORT` | no | API port; default `3000` |
| `TRUST_PROXY` | no | Which hops may set `X-Forwarded-*`; default `loopback` |
| `COLLECTOR_LOCK_PATH` | no | Lock file; default `./data/collector.lock` |
| `TICK_BUDGET` | no | Steam API calls per collector tick; default `100` |
| `NODE_ENV` | no | Set to `production` |

`MYSQL_HOST`, `MYSQL_DATABASE`, `MYSQL_USER`, and `MYSQL_PASSWORD` have no safe
production defaults; supply them explicitly. The database user must be allowed
to create and alter tables because migrations run at startup.

## Collector

Run one tick from cron:

```cron
*/10 * * * * cd /srv/cheevomax && /usr/bin/node collector.mjs tick >> /var/log/cheevomax-collector.log 2>&1
```

The tick is lock-protected: if a previous run is still working, the new run
exits successfully. It performs a bounded number of Steam requests, writes
snapshots, and rescoring runs at the end. `collector.mjs` also accepts the
maintenance commands (`seed`, `stats`, `rescore`, `schema`, `community`,
`store`, `owners`, `backfill`, `crawl-all`, `prune-games`, `discover`).

The collector and API must share the same `MYSQL_*` settings and
`COLLECTOR_LOCK_PATH` must point at a writable location. Run `seed` once before
the first tick to populate the crawl queue.

## Reverse proxy

Forward all traffic to `PORT`. The API relies on `TRUST_PROXY` to decide whether
to trust `X-Forwarded-Proto` and `X-Forwarded-For`:

- `TRUST_PROXY=loopback` when the proxy runs on the same host.
- A comma-separated IP/CIDR list when the proxy is elsewhere.
- `false` when clients reach the API directly.

Set `WEB_ORIGIN` and `PUBLIC_API_URL` to the public HTTPS origins, not the
internal proxy address.

## Upgrades

1. Pull the new revision.
2. Run `pnpm install --frozen-lockfile` if manifests or the lockfile changed.
3. Run `pnpm build`.
4. Restart the API process.

Migrations apply automatically on startup. Back up the database before a
release that adds a migration; migrations are additive but not automatically
reversible.

## cPanel example

This is the original hosting setup and remains a working reference. It assumes
Passenger-managed Node.js and SFTP deployment.

1. In cPanel **Setup Node.js App**, choose Node.js 22, point the application at
   the domain root, set the application root to the directory you deploy into,
   and set the startup file to `server.mjs`.
2. In **MySQL Database Wizard**, create a database and user, then grant the user
   all privileges on that database. Note the full names; cPanel prefixes them.
3. Add the environment variables from the table above in the Node.js App
   settings. Use the database host shown by cPanel (often `localhost`) and an
   absolute `COLLECTOR_LOCK_PATH` such as
   `/home/CPANEL_USER/cheevomax-data/collector.lock`. Do not set `PORT`;
   Passenger supplies it.
4. In cPanel Terminal, activate the Node environment shown on the app page,
   `cd` to the application root, and install:

   ```sh
   npx --yes pnpm@9.15.9 install --prod --frozen-lockfile
   ```

5. Restart the app and check `/health`.

A manual GitHub Actions workflow (`.github/workflows/deploy.yml`) builds the web
app and uploads the application files over SFTP, then touches `tmp/restart.txt`
to make Passenger restart. It does not run on push; start it with **Run
workflow** on `main`.

Configure these repository secrets:

- `SFTP_HOST`
- `SFTP_PORT` (optional, default `22`)
- `SFTP_USER`
- `SFTP_KEY`
- `SFTP_KNOWN_HOSTS`
- `SFTP_APP_REMOTE_PATH`

`SFTP_APP_REMOTE_PATH` is relative to the SFTP account's home and must already
exist. You can also upload the same files with your own SFTP/rsync tooling. If a
change modifies the manifests or lockfile, run the `pnpm install` step above
again after deploying.

A private `.env` in the application root also works for both the API and the
collector; restrict its permissions and never commit it.
