# The Driftlings community API as a container. Build from the repository root (the API reads the
# campaign's level files and the sim from the workspace packages):
#   docker build -f apps/api/Dockerfile -t driftlings-api .
# Data (the SQLite database and thumbnails) lives in /data: mount a volume there.
FROM node:24-slim

ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH CI=1
RUN corepack enable && corepack prepare pnpm@10.32.1 --activate

WORKDIR /app
# Manifests first, so dependency installs are cached until they change.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/
COPY packages/pathsim/package.json packages/pathsim/
COPY packages/levels3/package.json packages/levels3/
COPY packages/field/package.json packages/field/
COPY packages/net/package.json packages/net/
RUN pnpm install --frozen-lockfile --filter "@driftlings/api..." --ignore-scripts

COPY packages/pathsim packages/pathsim
COPY packages/levels3/src packages/levels3/src
COPY packages/levels3/levels packages/levels3/levels
COPY packages/field packages/field
COPY packages/net packages/net
COPY apps/api apps/api

ENV NODE_ENV=production HOST=0.0.0.0 PORT=8787 DB_PATH=/data/driftlings.sqlite BLOBS_DIR=/data/blobs GAME_RULES=real
VOLUME /data
EXPOSE 8787
WORKDIR /app/apps/api
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD node -e "fetch('http://127.0.0.1:8787/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "--import", "tsx", "src/node.ts"]
