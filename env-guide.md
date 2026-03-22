# Athena — Service Lifecycle Guide

> User-editable. Claude reads this file before managing services. Update when ports change or new services are added.

## Services

| Service Name | Port | Start Command | Stop Command | Verify URL |
|---|---|---|---|---|
| Athena MCP Server | 3000 | `node dist/index.js` | Kill by PID or port | `http://localhost:3000/health` |
| PostgreSQL | 5432 | `docker start postgres` | `docker stop postgres` | `PGPASSWORD=athena psql -U athena -h localhost -d athena -c 'SELECT 1'` |

## Start All Services

### PostgreSQL (standalone container)

The project uses an existing standalone PostgreSQL container named `postgres` (image: `postgres:16`).

```bash
# Start the container (if stopped)
docker start postgres
sleep 3

# Verify connection
PGPASSWORD=athena psql -U athena -h localhost -d athena -c "SELECT 1"
```

### PostgreSQL First-Time Setup

If the `athena` database, user, or pgvector extension do not exist yet:

```bash
# Create user and database
docker exec postgres psql -U postgres -c "CREATE USER athena WITH PASSWORD 'athena';"
docker exec postgres psql -U postgres -c "CREATE DATABASE athena OWNER athena;"

# Install pgvector extension (requires postgresql-16-pgvector package)
docker exec postgres bash -c "apt-get update && apt-get install -y postgresql-16-pgvector"
docker exec postgres psql -U postgres -d athena -c "CREATE EXTENSION IF NOT EXISTS vector;"

# Grant privileges
docker exec postgres psql -U postgres -d athena -c "GRANT ALL PRIVILEGES ON DATABASE athena TO athena;"
docker exec postgres psql -U postgres -d athena -c "GRANT ALL ON SCHEMA public TO athena;"

# Push Drizzle schema
npx drizzle-kit push
```

### Athena MCP Server

```bash
# Unix/macOS
node dist/index.js > /tmp/svc-athena-start.log 2>&1 &
sleep 3
head -30 /tmp/svc-athena-start.log
# → Extract PID from output; record in task-progress.md
```

```powershell
# Windows
cmd /c "start /b node dist/index.js > %TEMP%\svc-athena-start.log 2>&1"
Start-Sleep -Seconds 3
Get-Content $env:TEMP\svc-athena-start.log -TotalCount 30
```

## Verify Services Running

```bash
# PostgreSQL
pg_isready -U athena -h localhost -p 5432

# Athena MCP Server
curl -f http://localhost:3000/health
```

## Stop All Services

```bash
# By PID (preferred — use PID recorded in task-progress.md)
kill <PID>                              # Unix/macOS
taskkill /F /PID <PID>                  # Windows

# By port (fallback)
lsof -ti :3000 | xargs kill -9          # Unix/macOS
for /f "tokens=5" %a in ('netstat -ano ^| findstr :3000') do taskkill /F /PID %a  # Windows

# PostgreSQL
docker stop postgres
```

## Verify Services Stopped

```bash
lsof -i :3000                           # Unix/macOS — expect no output
lsof -i :5432                           # Unix/macOS — expect no output
netstat -ano | findstr :3000            # Windows — expect no output
```

## Restart Protocol (4 steps)

1. **Kill** — Stop All Services (by PID from task-progress.md, or by port)
2. **Verify dead** — run Verify Services Stopped; poll port max 5 seconds — must not respond
3. **Start** — run Start All Services with output capture → `head -30` → extract new PID/port → update task-progress.md
4. **Verify alive** — run Verify Services Running; poll health endpoint max 10 seconds — must respond

## Testing Environment

### .env Loading

`vitest.config.ts` loads `.env` via `dotenv` at import time, so all tests (unit + integration) have access to `DATABASE_URL` and other env vars.

### Integration Tests

Integration tests are guarded by `if (!process.env.DATABASE_URL)` — they skip with a log message when the DB is unavailable, and run against real PostgreSQL when `DATABASE_URL` is set.

**To run integration tests:**
1. Ensure PostgreSQL container is running: `docker start postgres`
2. Run tests: `npx vitest run`

Integration tests automatically clean up their test data (DELETE inserted rows after each test).

### Database Credentials

| Key | Value | Notes |
|-----|-------|-------|
| User | `athena` | Created via `CREATE USER athena WITH PASSWORD 'athena'` |
| Password | `athena` | |
| Database | `athena` | Created via `CREATE DATABASE athena OWNER athena` |
| Host | `localhost` | Docker container `postgres` with port 5432 mapped |
| Port | `5432` | |
| Connection String | `postgresql://athena:athena@localhost:5432/athena` | Set in `.env` as `DATABASE_URL` |

### Required Extensions

| Extension | Version | Install Command |
|-----------|---------|----------------|
| pgvector | (bundled with postgresql-16-pgvector) | `docker exec postgres bash -c "apt-get update && apt-get install -y postgresql-16-pgvector"` |

> **Note**: pgvector is installed inside the container at runtime. If the container is recreated (not just restarted), you must re-run the First-Time Setup.
