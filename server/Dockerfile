# BranchLab API: Express + SQLite (node:sqlite), TypeScript run directly by
# Node (type stripping), so there is no compile step and no compiler in the image.

# Stage 1: install production dependencies with npm
FROM node:26.14.0-alpine3.24 AS deps
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev --no-audit --no-fund

# Stage 2: runtime. Only node + our code + node_modules, no npm.
FROM node:26.14.0-alpine3.24

LABEL org.opencontainers.image.source="https://github.com/Petya122/branchlab" \
      org.opencontainers.image.description="BranchLab API - saved labs (Express + SQLite)"

# Same idea as the frontend image: pull in Alpine fixes newer than the base
# image (CI changes APK_CACHE_BUST on every run, so this layer is never stale).
# npm itself is removed: the API never runs it, and the npm bundled with the
# base image is where Trivy finds vulnerable packages (undici, brace-expansion).
ARG APK_CACHE_BUST=local
RUN echo "apk upgrade (cache bust: ${APK_CACHE_BUST})" && apk upgrade --no-cache \
 && rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx /root/.npm

ENV NODE_ENV=production \
    PORT=3000 \
    DB_PATH=/data/labs.db

WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY package.json ./
COPY src ./src

# The database lives on a volume, owned by the unprivileged "node" user (uid 1000)
RUN mkdir -p /data && chown node:node /data
VOLUME /data
USER node

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/api/health').then(r => process.exit(r.ok ? 0 : 1), () => process.exit(1))"

CMD ["node", "src/server.ts"]
