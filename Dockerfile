# ==============================================================================
# SINDEAN Doors ERP — Multi-stage Production / Staging Dockerfile
# Optimized for Coolify and Docker Compose deployments
# ==============================================================================

# ── Stage 1: Build & Package ───────────────────────────────────────────────────
FROM node:22-bookworm-slim AS builder

WORKDIR /app

# Install pnpm matching project requirements
RUN npm install -g pnpm@10.15.1

# Install build dependencies and patch files
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml* ./
COPY patches/ ./patches/

# Install all dependencies (frozen lockfile for reproducible builds)
RUN pnpm install --frozen-lockfile

# Copy application sources
COPY client/ ./client/
COPY server/ ./server/
COPY shared/ ./shared/
COPY drizzle/ ./drizzle/
COPY vite.config.ts tsconfig.json tsconfig.node.json components.json ./

# Build frontend and server bundles
RUN pnpm run build

# Prune devDependencies to keep image lean
RUN pnpm prune --prod

# ── Stage 2: Production Runner ────────────────────────────────────────────────
FROM node:22-bookworm-slim AS runner

WORKDIR /app

# Install runtime utilities (curl for container healthcheck)
RUN apt-get update && apt-get install -y --no-install-recommends \
    curl \
    ca-certificates \
    && rm -rf /var/lib/apt/lists/*

# Runtime environment defaults
ENV NODE_ENV=production
ENV PORT=3000

# Copy application artifacts from builder
COPY --from=builder /app/package.json ./package.json
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/drizzle ./drizzle

# Copy migration and bootstrap automation scripts
COPY scripts/migrate.mjs ./scripts/migrate.mjs
COPY scripts/bootstrap-seed.mjs ./scripts/bootstrap-seed.mjs
COPY docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh

# Setup permissions and persistent uploads directory
RUN chmod +x /usr/local/bin/docker-entrypoint.sh && \
    mkdir -p /app/uploads && \
    chown -R node:node /app

# Run as non-privileged user for container security
USER node

# Default port exposed for Coolify Traefik reverse proxy
EXPOSE 3000

# Container healthcheck
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD curl -f http://localhost:3000/ || exit 1

ENTRYPOINT ["docker-entrypoint.sh"]
CMD ["node", "dist/index.js"]
