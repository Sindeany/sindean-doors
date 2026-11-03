#!/bin/sh
set -e

# ==============================================================================
# SINDEAN Doors ERP — Production/Staging Container Entrypoint
# ==============================================================================

# 1. Dedicated Migration Command (run once during deployment / upgrade)
if [ "$1" = "migrate" ]; then
  echo "==> [SINDEAN-ERP] Running database migrations (0000 -> 0015)..."
  exec node scripts/migrate.mjs
fi

# 2. Dedicated Bootstrap Seeding Command (run once for clean lab/staging setup)
if [ "$1" = "seed" ]; then
  echo "==> [SINDEAN-ERP] Running idempotent bootstrap seeding..."
  exec node scripts/bootstrap-seed.mjs
fi

# 3. Optional Explicit Flag (only if operator deliberately set RUN_MIGRATIONS=true)
if [ "$RUN_MIGRATIONS" = "true" ]; then
  echo "==> [SINDEAN-ERP] RUN_MIGRATIONS flag detected: Applying migrations..."
  node scripts/migrate.mjs
fi

# 4. Optional Explicit Flag for Lab Mode Seeding (strictly off by default in production)
if [ "$RUN_BOOTSTRAP_SEED" = "true" ]; then
  echo "==> [SINDEAN-ERP] RUN_BOOTSTRAP_SEED flag detected: Seeding reference lab data..."
  node scripts/bootstrap-seed.mjs
fi

# 5. Default: Start the application without altering database schema or data
echo "==> [SINDEAN-ERP] Starting server: $@"
exec "$@"
