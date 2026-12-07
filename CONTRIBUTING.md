# Contributing to Cheevomax

Thanks for taking the time to contribute. This document explains how to get a
development environment running, what the project expects from changes, and how
to submit them.

By participating, you agree to follow the [Code of Conduct](CODE_OF_CONDUCT.md).

## Getting started

See the [README](README.md) for prerequisites, environment variables, database
setup, and the commands to run each app. The short version:

```bash
pnpm install
docker compose up -d db      # optional local MariaDB
cp .env.example .env         # then fill in STEAM_API_KEY and SESSION_SECRET
pnpm typecheck
pnpm test
```

Run the API and web app in separate terminals:

```bash
pnpm dev:api
pnpm dev:web
```

## Project layout

| Path | Purpose |
| --- | --- |
| `apps/api` | Fastify HTTP API, Steam OpenID login, library sync, serves the built web app |
| `apps/collector` | Cron-style worker that snapshots Steam achievement data and scores the corpus |
| `apps/web` | React + Vite + Tailwind single-page app |
| `packages/shared` | Database schema, Steam clients, scoring, recommendations, shared types |
| `docs` | Architecture, scoring, data-source, deployment, and historical design notes |

## Before you open a pull request

Run the full local check suite:

```bash
pnpm typecheck
pnpm lint
pnpm test
pnpm --filter @cheevomax/web build
```

If you changed the database schema:

```bash
pnpm db:generate
```

Commit the generated SQL file and the `meta/` changes together. Never edit an
existing migration that has already been applied; add a new one.

## Code guidelines

- Keep changes focused. Separate refactors from behaviour changes.
- Prefer shared helpers in `packages/shared` or `apps/web/src` over copy-paste.
- Preserve the existing type strictness. Avoid `any` and `as unknown as` unless
  you are isolating an external payload and document why.
- Add tests for scoring, parsing, scheduling, and other pure logic. API route
  changes should get a `fastify.inject()` test where practical.
- Do not commit `.env`, API keys, database dumps, or collected Steam data.
- Use clear commit messages, for example `fix(api): handle expired sessions`.

## Reporting bugs and requesting features

Open a GitHub issue with:

- what you expected to happen,
- what actually happened,
- steps to reproduce,
- relevant logs or screenshots,
- the Node and pnpm versions you used.

For security issues, follow [SECURITY.md](SECURITY.md) instead of opening a
public issue.

## License

By contributing, you agree that your contributions are licensed under the
[MIT License](LICENSE).
