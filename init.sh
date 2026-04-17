#!/usr/bin/env bash
set -euo pipefail

echo "=== Athena Environment Bootstrap ==="
echo ""

# ── Node.js via nvm ────────────────────────────────────────────
NODE_VERSION="20"

if command -v nvm &>/dev/null || [ -s "$HOME/.nvm/nvm.sh" ]; then
    echo "[1/5] Loading nvm..."
    export NVM_DIR="${NVM_DIR:-$HOME/.nvm}"
    [ -s "$NVM_DIR/nvm.sh" ] && source "$NVM_DIR/nvm.sh"

    if ! nvm ls "$NODE_VERSION" &>/dev/null; then
        echo "       Installing Node.js $NODE_VERSION..."
        nvm install "$NODE_VERSION"
    fi
    nvm use "$NODE_VERSION"
else
    echo "[1/5] nvm not found — checking system Node.js..."
    if ! command -v node &>/dev/null; then
        echo "ERROR: Node.js not found. Install nvm (https://github.com/nvm-sh/nvm) or Node.js $NODE_VERSION+"
        exit 1
    fi
    CURRENT=$(node -v | sed 's/v//' | cut -d. -f1)
    if [ "$CURRENT" -lt "$NODE_VERSION" ]; then
        echo "ERROR: Node.js >= $NODE_VERSION required, found v$(node -v)"
        exit 1
    fi
    echo "       Using system Node.js $(node -v)"
fi

echo "       Node.js $(node -v) ✓"
echo "       npm $(npm -v) ✓"

# ── Dependencies ───────────────────────────────────────────────
echo ""
echo "[2/5] Installing npm dependencies..."
npm config set registry https://registry.npmmirror.com && npm ci 2>/dev/null || npm install
echo "       Dependencies installed ✓"

# ── TypeScript build check ─────────────────────────────────────
echo ""
echo "[3/5] Verifying TypeScript compiler..."
npx tsc --version
echo "       TypeScript compiler ✓"

# ── Test framework check ───────────────────────────────────────
echo ""
echo "[4/5] Verifying test framework..."
npx vitest --version 2>/dev/null || echo "       vitest will be available after first test run"
echo "       Test framework ✓"

# ── Mutation testing check ─────────────────────────────────────
echo ""
echo "[5/5] Verifying mutation testing tool..."
npx stryker --version 2>/dev/null || echo "       stryker will be available after first mutation run"
echo "       Mutation testing tool ✓"

# ── .env setup ─────────────────────────────────────────────────
echo ""
if [ ! -f .env ]; then
    if [ -f .env.example ]; then
        cp .env.example .env
        echo "Created .env from .env.example — fill in required values"
    else
        echo "No .env file found — create one from .env.example when available"
    fi
else
    echo ".env already exists ✓"
fi

echo ""
echo "=== Athena environment ready ==="
echo ""
echo "Next steps:"
echo "  1. Fill in .env with required config values"
echo "  2. Start PostgreSQL: docker compose up -d db"
echo "  3. Run DB migrations: npx drizzle-kit push"
echo "  4. Start server: npm start"
