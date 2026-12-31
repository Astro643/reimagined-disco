# syntax=docker/dockerfile:1
FROM node:24-bookworm-slim AS build
WORKDIR /app

# Use the package manager declared by package.json; cache dependencies separately from source.
RUN npm install --global npm@11.13.0
COPY package.json package-lock.json ./
RUN npm ci --include=dev && npm cache clean --force
COPY . .
RUN npm run typecheck

FROM node:24-bookworm-slim AS runtime
ENV NODE_ENV=production \
    PORT=10000
WORKDIR /app

# Remix compiles browser assets at runtime and the server runs TypeScript source.
# Keep the locked tooling dependencies rather than pruning required runtime compilation tools.
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/package.json /app/package-lock.json /app/tsconfig.json /app/server.ts ./
COPY --from=build --chown=node:node /app/app ./app
COPY --from=build --chown=node:node /app/public ./public
COPY --from=build --chown=node:node /app/scripts ./scripts
RUN mkdir -p /app/.cache && chown node:node /app /app/.cache
USER node
EXPOSE 10000
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || '10000') + '/healthz').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"
# Exec form: Node receives the platform's shutdown signal directly.
CMD ["node", "--import", "remix/node-tsx", "server.ts"]
