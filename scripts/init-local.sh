#!/usr/bin/env bash
set -euo pipefail

# ── Athena Local Initialization Script ──────────────────────────────
# Creates PostgreSQL user/database, runs migrations, seeds data,
# and starts the application.
#
# Prerequisites: PostgreSQL 16 + pgvector installed
# Usage: ./scripts/init-local.sh [--db-only | --app-only | --skip-seed]

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
PROJECT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
cd "$PROJECT_DIR"

# Load .env
if [ -f .env ]; then
  set -a; source .env; set +a
fi

DB_USER="${DB_USER:-athena}"
DB_PASS="${DB_PASS:-athena}"
DB_NAME="${DB_NAME:-athena}"
DB_HOST="${DB_HOST:-localhost}"
DB_PORT="${DB_PORT:-5432}"
DATABASE_URL="${DATABASE_URL:-postgresql://$DB_USER:$DB_PASS@$DB_HOST:$DB_PORT/$DB_NAME}"
APP_PORT="${PORT:-3000}"

SKIP_DB=false
SKIP_APP=false
SKIP_SEED=false

for arg in "$@"; do
  case "$arg" in
    --db-only)  SKIP_APP=true ;;
    --app-only) SKIP_DB=true ;;
    --skip-seed) SKIP_SEED=true ;;
    -h|--help)
      echo "Usage: $0 [--db-only | --app-only | --skip-seed]"
      echo ""
      echo "  --db-only    Only initialize database (no app start)"
      echo "  --app-only   Only build and start app (skip DB setup)"
      echo "  --skip-seed  Skip seed data insertion"
      exit 0
      ;;
  esac
done

info()  { echo -e "\033[1;34m[INFO]\033[0m $*"; }
ok()    { echo -e "\033[1;32m[OK]\033[0m $*"; }
warn()  { echo -e "\033[1;33m[WARN]\033[0m $*"; }
fail()  { echo -e "\033[1;31m[FAIL]\033[0m $*"; exit 1; }

# ── Step 1: Database Setup ──────────────────────────────────────────
if [ "$SKIP_DB" = false ]; then
  info "Setting up PostgreSQL database..."

  # Ensure PostgreSQL is running
  if ! pg_isready -h "$DB_HOST" -p "$DB_PORT" &>/dev/null; then
    info "Starting PostgreSQL service..."
    sudo systemctl start postgresql || fail "Cannot start PostgreSQL. Run: sudo systemctl start postgresql"
  fi
  ok "PostgreSQL is running"

  # Create user if not exists
  if sudo -u postgres psql -tAc "SELECT 1 FROM pg_roles WHERE rolname='$DB_USER'" | grep -q 1; then
    ok "User '$DB_USER' already exists"
  else
    sudo -u postgres psql -c "CREATE USER $DB_USER WITH PASSWORD '$DB_PASS';" || fail "Failed to create user"
    ok "Created user '$DB_USER'"
  fi

  # Create database if not exists
  if sudo -u postgres psql -lqt | cut -d\| -f1 | grep -qw "$DB_NAME"; then
    ok "Database '$DB_NAME' already exists"
  else
    sudo -u postgres psql -c "CREATE DATABASE $DB_NAME OWNER $DB_USER;" || fail "Failed to create database"
    ok "Created database '$DB_NAME'"
  fi

  # Create pgvector extension
  sudo -u postgres psql -d "$DB_NAME" -c "CREATE EXTENSION IF NOT EXISTS vector;" || fail "Failed to create pgvector extension"
  ok "pgvector extension ready"

  # Grant privileges
  sudo -u postgres psql -c "GRANT ALL PRIVILEGES ON DATABASE $DB_NAME TO $DB_USER;" || true
  sudo -u postgres psql -d "$DB_NAME" -c "GRANT ALL ON SCHEMA public TO $DB_USER;" || true
  ok "Privileges granted"

  # Verify connection
  if PGPASSWORD="$DB_PASS" psql -h "$DB_HOST" -p "$DB_PORT" -U "$DB_USER" -d "$DB_NAME" -c "SELECT extname FROM pg_extension WHERE extname='vector';" | grep -q vector; then
    ok "Database connection verified, pgvector active"
  else
    fail "Cannot connect to database or pgvector not available"
  fi

  # Run Drizzle migration (push schema)
  info "Running database migration (drizzle-kit push)..."
  DATABASE_URL="$DATABASE_URL" npx drizzle-kit push --force || fail "Drizzle push failed"
  ok "Database schema migrated"

  # Seed default data
  if [ "$SKIP_SEED" = false ]; then
    info "Seeding default source configs..."
    DATABASE_URL="$DATABASE_URL" npm run db:seed || warn "Seed failed (may already be seeded)"
    ok "Seed complete"
  else
    info "Skipping seed (--skip-seed)"
  fi

  echo ""
  ok "Database initialization complete"
fi

# ── Step 2: Build & Start Application ───────────────────────────────
if [ "$SKIP_APP" = false ]; then
  info "Installing dependencies..."
  npm config set registry https://registry.npmmirror.com && npm install --loglevel=error || fail "npm install failed"
  ok "Dependencies installed"

  info "Building TypeScript..."
  npm run build || fail "Build failed"
  ok "Build complete"

  echo ""
  info "Starting Athena MCP Server on port $APP_PORT..."
  info "  Health:      http://localhost:$APP_PORT/health"
  info "  MCP:         http://localhost:$APP_PORT/mcp"
  info "  Pipeline:    POST http://localhost:$APP_PORT/api/pipeline/run"
  info "  News query:  GET  http://localhost:$APP_PORT/api/news"
  echo ""

  DATABASE_URL="$DATABASE_URL" node dist/index.js
fi
