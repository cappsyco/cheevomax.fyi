FROM mcr.microsoft.com/devcontainers/typescript-node:1-22-bookworm

# Keep a native build toolchain available for optional native dependencies.
RUN apt-get update \
 && apt-get install -y --no-install-recommends build-essential python3 \
 && rm -rf /var/lib/apt/lists/*

# Pin pnpm to match CI/local expectations.
RUN corepack enable && corepack prepare pnpm@9.15.9 --activate
