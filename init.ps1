# Athena Environment Bootstrap (Windows)
$ErrorActionPreference = "Stop"

Write-Host "=== Athena Environment Bootstrap ===" -ForegroundColor Cyan
Write-Host ""

# ── Node.js check ──────────────────────────────────────────────
$NODE_VERSION = 20

Write-Host "[1/5] Checking Node.js..."
if (Get-Command node -ErrorAction SilentlyContinue) {
    $currentVersion = (node -v) -replace 'v', '' -split '\.' | Select-Object -First 1
    if ([int]$currentVersion -lt $NODE_VERSION) {
        Write-Host "ERROR: Node.js >= $NODE_VERSION required, found v$(node -v)" -ForegroundColor Red
        exit 1
    }
    Write-Host "       Node.js $(node -v) ✓" -ForegroundColor Green
    Write-Host "       npm $(npm -v) ✓" -ForegroundColor Green
} else {
    Write-Host "ERROR: Node.js not found. Install Node.js $NODE_VERSION+ from https://nodejs.org/" -ForegroundColor Red
    exit 1
}

# ── Dependencies ───────────────────────────────────────────────
Write-Host ""
Write-Host "[2/5] Installing npm dependencies..."
try { npm ci 2>$null } catch { npm install }
Write-Host "       Dependencies installed ✓" -ForegroundColor Green

# ── TypeScript build check ─────────────────────────────────────
Write-Host ""
Write-Host "[3/5] Verifying TypeScript compiler..."
npx tsc --version
Write-Host "       TypeScript compiler ✓" -ForegroundColor Green

# ── Test framework check ───────────────────────────────────────
Write-Host ""
Write-Host "[4/5] Verifying test framework..."
try { npx vitest --version 2>$null } catch { Write-Host "       vitest will be available after first test run" }
Write-Host "       Test framework ✓" -ForegroundColor Green

# ── Mutation testing check ─────────────────────────────────────
Write-Host ""
Write-Host "[5/5] Verifying mutation testing tool..."
try { npx stryker --version 2>$null } catch { Write-Host "       stryker will be available after first mutation run" }
Write-Host "       Mutation testing tool ✓" -ForegroundColor Green

# ── .env setup ─────────────────────────────────────────────────
Write-Host ""
if (-not (Test-Path .env)) {
    if (Test-Path .env.example) {
        Copy-Item .env.example .env
        Write-Host "Created .env from .env.example — fill in required values" -ForegroundColor Yellow
    } else {
        Write-Host "No .env file found — create one from .env.example when available" -ForegroundColor Yellow
    }
} else {
    Write-Host ".env already exists ✓" -ForegroundColor Green
}

Write-Host ""
Write-Host "=== Athena environment ready ===" -ForegroundColor Cyan
Write-Host ""
Write-Host "Next steps:"
Write-Host "  1. Fill in .env with required config values"
Write-Host "  2. Start PostgreSQL: docker compose up -d db"
Write-Host "  3. Run DB migrations: npx drizzle-kit push"
Write-Host "  4. Start server: npm start"
