FROM mcr.microsoft.com/devcontainers/typescript-node:1-22-bookworm

# Native build toolchain for better-sqlite3 (prebuilds usually suffice, but keep it available)
RUN apt-get update \
 && apt-get install -y --no-install-recommends build-essential python3 \
 && rm -rf /var/lib/apt/lists/*

# Pin pnpm to match CI/local expectations
RUN corepack enable && corepack prepare pnpm@9.15.9 --activate
