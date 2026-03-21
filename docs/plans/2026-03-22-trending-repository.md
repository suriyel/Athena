# Feature Detailed Design: TrendingRepository (star time-series) (Feature #6)

**Date**: 2026-03-22
**Feature**: #6 — TrendingRepository (star time-series)
**Priority**: high
**Dependencies**: #2 (DB schema), #3 (Config), #4 (Logger)
**Design Reference**: docs/plans/2026-03-22-athena-design.md § 4.1.2
**SRS Reference**: FR-002 (GitHub Trending Projects Query), FR-002a (Trending Time-Series Data)

## Context

TrendingRepository provides the data access layer for the `star_history` table, enabling daily star count recording, growth calculation over a sliding window, and retrieval of trending repositories ranked by weekly star growth. It is consumed by QueryService to answer trending-project queries (FR-002) and by PipelineService to persist daily star snapshots (FR-002a).

## Design Alignment

**Key classes**: `TrendingRepository` with methods `recordStarCount`, `getGrowth`, `findTrending`
**Interaction flow**: QueryService -> TrendingRepository -> PostgreSQL (for trending queries); PipelineService -> TrendingRepository (for star count recording)
**Third-party deps**: `drizzle-orm` (ORM), `pg` (PostgreSQL driver)
**Deviations**: None

From design § 4.1.2 class diagram:
```
class TrendingRepository {
    -db: DrizzleInstance
    +findTrending(limit: number, offset: number): Promise<TrendingItem[]>
    +recordStarCount(repoUrl: string, stars: number): Promise<void>
    +getGrowth(repoUrl: string, days: number): Promise<number | null>
}
```

From the `star_history` table schema:
```sql
CREATE TABLE star_history (
    id SERIAL PRIMARY KEY,
    repo_url VARCHAR(2048) NOT NULL REFERENCES contents(url),
    stars_count INTEGER NOT NULL,
    recorded_at DATE NOT NULL,
    UNIQUE(repo_url, recorded_at)
);
```

## SRS Requirement

**FR-002: GitHub Trending Projects Query** (Must):
- EARS: When the Agent invokes `search_trending`, the system shall return the top N repositories ranked by weekly star growth (descending).
- Acceptance: results ordered by 7-day growth descending; pagination via limit/offset; empty list when no data.

**FR-002a: Trending Time-Series Data** (Must):
- EARS: The system shall record daily star counts per repository. Growth is defined as `stars_today - stars_N_days_ago`.
- Acceptance: one record per (repo_url, recorded_at) pair; upsert semantics on duplicate date; growth returns null when no history exists.

## Component Data-Flow Diagram

N/A — single-class feature. TrendingRepository is a single class wrapping Drizzle ORM queries against the `star_history` table.

## Interface Contract

| Method | Signature | Preconditions | Postconditions | Raises |
|--------|-----------|---------------|----------------|--------|
| `recordStarCount` | `recordStarCount(repoUrl: string, stars: number): Promise<void>` | `repoUrl` references a valid URL in `contents` table; `stars` >= 0 | A row is inserted into `star_history` with today's date; if a row already exists for (repoUrl, today), the `stars_count` is updated (upsert) | `DatabaseError` if repoUrl FK violation (no matching contents.url) |
| `getGrowth` | `getGrowth(repoUrl: string, days: number): Promise<number \| null>` | `repoUrl` is a non-empty string; `days` > 0 | Returns `latest_stars - earliest_stars` within the date range `[today - days, today]`; returns `null` if no star_history records exist for the repo in that range | None |
| `findTrending` | `findTrending(limit: number, offset: number): Promise<TrendingItem[]>` | `limit` > 0; `offset` >= 0 | Returns up to `limit` items ordered by 7-day star growth descending, skipping `offset` items; each item includes `repoUrl`, `weeklyGrowth`, `latestStars` | None (returns empty array if no data) |

**Design rationale**:
- `recordStarCount` uses ON CONFLICT (upsert) to handle re-runs on the same day without errors
- `getGrowth` uses earliest and latest records within the window, not strictly N days apart, so it works when fewer than `days` records exist
- `findTrending` hardcodes a 7-day window for growth calculation, matching FR-002's weekly growth ranking
- `TrendingItem` is a lightweight type containing only trending-relevant fields, not the full `contents` row

## Internal Sequence Diagram

N/A — single-class implementation with direct Drizzle ORM calls per method. Error paths documented in Algorithm error handling tables below.

## Algorithm / Core Logic

### recordStarCount

#### Flow Diagram

```mermaid
flowchart TD
    A["Start: recordStarCount(repoUrl, stars)"] --> B["Compute today = current date (YYYY-MM-DD)"]
    B --> C["Execute UPSERT: INSERT INTO star_history (repo_url, stars_count, recorded_at) VALUES ($1, $2, $3)"]
    C --> D["ON CONFLICT (repo_url, recorded_at) DO UPDATE SET stars_count = $2"]
    D --> E["Return void"]
```

#### Pseudocode

```
FUNCTION recordStarCount(repoUrl: string, stars: number) -> void
  // Step 1: Get today's date as YYYY-MM-DD string
  today = new Date().toISOString().split('T')[0]

  // Step 2: Upsert into star_history
  db.insert(starHistory)
    .values({
      repoUrl: repoUrl,
      starsCount: stars,
      recordedAt: today,
    })
    .onConflictDoUpdate({
      target: [starHistory.repoUrl, starHistory.recordedAt],
      set: { starsCount: stars },
    })

  RETURN
END
```

#### Boundary Decisions

| Parameter | Min | Max | Empty/Null | At boundary |
|-----------|-----|-----|------------|-------------|
| repoUrl | N/A | 2048 chars | Not allowed (precondition) | Must exist in contents.url (FK) |
| stars | 0 | No hard max | Not allowed (precondition) | stars=0 is valid (new repo with no stars) |

#### Error Handling

| Condition | Detection | Response | Recovery |
|-----------|-----------|----------|----------|
| repoUrl not in contents table | DB throws FK constraint violation | Let error propagate as DatabaseError | Caller must ensure contents row exists first |
| Duplicate (repoUrl, recordedAt) | ON CONFLICT clause matches | Update stars_count to new value (upsert) | Automatic — no error raised |
| Database connection failure | Drizzle throws error | Let error propagate | Caller handles retry |

### getGrowth

#### Flow Diagram

```mermaid
flowchart TD
    A["Start: getGrowth(repoUrl, days)"] --> B["Compute startDate = today - days"]
    B --> C["Query: SELECT stars_count, recorded_at FROM star_history WHERE repo_url = $1 AND recorded_at >= $2 ORDER BY recorded_at ASC"]
    C --> D{Rows returned?}
    D -->|No rows| E["Return null"]
    D -->|Yes| F{Only 1 row?}
    F -->|Yes| G["Return 0"]
    F -->|No| H["earliest = first row stars_count"]
    H --> I["latest = last row stars_count"]
    I --> J["Return latest - earliest"]
```

#### Pseudocode

```
FUNCTION getGrowth(repoUrl: string, days: number) -> number | null
  // Step 1: Compute date range boundary
  startDate = dateSubtract(today(), days)

  // Step 2: Fetch all records in the window, ordered by date ascending
  rows = db.select({
    starsCount: starHistory.starsCount,
    recordedAt: starHistory.recordedAt,
  })
  .from(starHistory)
  .where(
    and(
      eq(starHistory.repoUrl, repoUrl),
      gte(starHistory.recordedAt, startDate)
    )
  )
  .orderBy(asc(starHistory.recordedAt))

  // Step 3: Handle edge cases
  IF rows.length == 0 THEN
    RETURN null
  END

  IF rows.length == 1 THEN
    RETURN 0
  END

  // Step 4: Compute growth
  earliest = rows[0].starsCount
  latest = rows[rows.length - 1].starsCount
  RETURN latest - earliest
END
```

#### Boundary Decisions

| Parameter | Min | Max | Empty/Null | At boundary |
|-----------|-----|-----|------------|-------------|
| repoUrl | N/A | N/A | Not allowed (precondition) | Non-existent repoUrl returns null (no rows) |
| days | 1 | No hard max | Not allowed (precondition: > 0) | days=1 looks at today only; days=7 is the standard weekly window |
| rows returned | 0 | days+1 (at most) | 0 rows -> return null | 1 row -> return 0; 2+ rows -> latest - earliest |

#### Error Handling

| Condition | Detection | Response | Recovery |
|-----------|-----------|----------|----------|
| No star_history records for repoUrl in range | Query returns 0 rows | Return `null` | Caller interprets null as "no data available" |
| Only 1 record in range | rows.length == 1 | Return `0` (no growth measurable) | Caller receives 0 growth |
| Fewer than `days` records | Implicit — uses available data | Return `latest - earliest` from available records | Growth is computed from whatever data exists |
| Database connection failure | Drizzle throws error | Let error propagate | Caller handles retry |

### findTrending

#### Flow Diagram

```mermaid
flowchart TD
    A["Start: findTrending(limit, offset)"] --> B["Compute startDate = today - 7 days"]
    B --> C["Build subquery: for each repo_url in star_history where recorded_at >= startDate, compute growth = MAX(stars_count) filter (recorded_at = max_date) - MAX(stars_count) filter (recorded_at = min_date)"]
    C --> D["Simplified: use a CTE/subquery that gets earliest and latest stars_count per repo_url within the 7-day window"]
    D --> E["ORDER BY weekly_growth DESC"]
    E --> F["LIMIT $1 OFFSET $2"]
    F --> G{Results empty?}
    G -->|Yes| H["Return []"]
    G -->|No| I["Map rows to TrendingItem[]"]
    I --> J["Return TrendingItem[]"]
```

#### Pseudocode

```
FUNCTION findTrending(limit: number, offset: number) -> TrendingItem[]
  // Step 1: Compute the 7-day window boundary
  startDate = dateSubtract(today(), 7)

  // Step 2: Use raw SQL for the growth calculation
  // For each repo_url with records in the window:
  //   - Get the stars_count from the earliest recorded_at
  //   - Get the stars_count from the latest recorded_at
  //   - growth = latest_stars - earliest_stars
  rows = db.execute(sql`
    WITH repo_window AS (
      SELECT
        repo_url,
        stars_count,
        recorded_at,
        ROW_NUMBER() OVER (PARTITION BY repo_url ORDER BY recorded_at ASC) AS rn_asc,
        ROW_NUMBER() OVER (PARTITION BY repo_url ORDER BY recorded_at DESC) AS rn_desc
      FROM star_history
      WHERE recorded_at >= ${startDate}
    ),
    growth_calc AS (
      SELECT
        e.repo_url,
        l.stars_count AS latest_stars,
        l.stars_count - e.stars_count AS weekly_growth
      FROM repo_window e
      JOIN repo_window l ON e.repo_url = l.repo_url
      WHERE e.rn_asc = 1 AND l.rn_desc = 1
    )
    SELECT repo_url, weekly_growth, latest_stars
    FROM growth_calc
    ORDER BY weekly_growth DESC
    LIMIT ${limit} OFFSET ${offset}
  `)

  // Step 3: Map to TrendingItem
  RETURN rows.map(row => ({
    repoUrl: row.repo_url,
    weeklyGrowth: row.weekly_growth,
    latestStars: row.latest_stars,
  }))
END
```

#### Boundary Decisions

| Parameter | Min | Max | Empty/Null | At boundary |
|-----------|-----|-----|------------|-------------|
| limit | 1 | No hard max | N/A (precondition: > 0) | limit=1 returns the single top trending repo |
| offset | 0 | No hard max | N/A (precondition: >= 0) | offset=0 returns from start; offset > total repos returns [] |
| startDate | today - 7 | today | N/A (computed) | Repos with only 1 record in window get growth=0 |
| weekly_growth result | negative (stars lost) | unbounded positive | 0 if only 1 record | Negative growth is valid (repo lost stars) |

#### Error Handling

| Condition | Detection | Response | Recovery |
|-----------|-----------|----------|----------|
| No repos with star_history in 7-day window | Query returns 0 rows | Return empty array `[]` | Caller handles empty result |
| All repos have only 1 data point | growth = 0 for all | Return repos with growth=0, ordered by growth DESC | Valid result — no measurable growth |
| Database connection failure | Drizzle throws error | Let error propagate | Caller handles retry |

## State Diagram

N/A — stateless feature. TrendingRepository is a stateless data access class; `star_history` rows are append-only time-series data with no lifecycle state managed by this repository.

## Test Inventory

| ID | Category | Traces To | Input / Setup | Expected | Kills Which Bug? |
|----|----------|-----------|---------------|----------|-----------------|
| T1 | happy path | VS-1, FR-002a | Insert content row url='https://github.com/repo-a'. Call recordStarCount('https://github.com/repo-a', 100). Query star_history for repo-a. | Row exists with stars_count=100, recorded_at=today | Missing insert; wrong column mapping |
| T2 | happy path | VS-1, FR-002a | Record star count for repo-a with 100, then record again for repo-a with 150 (same day). Query star_history. | Only 1 row for repo-a today with stars_count=150 (upsert updated) | Missing ON CONFLICT clause; insert throws on duplicate |
| T3 | happy path | VS-1, FR-002a | Insert 7 daily records for repo-a: day -6=100, day -5=105, day -4=110, day -3=115, day -2=120, day -1=125, day 0=150. Call getGrowth('https://github.com/repo-a', 7). | Returns 50 (150 - 100) | Wrong row selection (not using earliest/latest); off-by-one in date range |
| T4 | happy path | VS-2, FR-002a | Insert 3 daily records for repo-b: day -2=100, day -1=120, day 0=130. Call getGrowth('https://github.com/repo-b', 7). | Returns 30 (130 - 100) using available data | Requires exactly N days of data instead of using available; returns null for partial data |
| T5 | happy path | VS-3, FR-002 | Insert 5 repos with 7-day histories: repo-a growth=50, repo-b growth=30, repo-c growth=80, repo-d growth=10, repo-e growth=60. Call findTrending(3, 0). | Returns [repo-c(80), repo-e(60), repo-a(50)] in that order | Wrong sort direction (ASC instead of DESC); incorrect growth calculation |
| T6 | happy path | VS-3, FR-002 | Same 5 repos as T5. Call findTrending(3, 3). | Returns [repo-b(30), repo-d(10)] — offset skips first 3 | Offset not applied; wrong offset semantics |
| T7 | happy path | FR-002 | findTrending(10, 0) with repos that have varying growth including growth=0 | Repos with growth=0 included, still ordered correctly | Repos with zero growth excluded from results |
| T8 | boundary | §getGrowth boundary | getGrowth for a repoUrl with no star_history records at all | Returns null | Returns 0 instead of null; throws error on empty result |
| T9 | boundary | §getGrowth boundary | Insert only 1 record for repo-c at day 0 with stars=500. Call getGrowth('https://github.com/repo-c', 7). | Returns 0 (only 1 data point, no growth measurable) | Returns null for single record; throws on length==1 |
| T10 | boundary | §getGrowth boundary | getGrowth with days=1 (only today). Insert 1 record for today. | Returns 0 (single record in 1-day window) | Off-by-one excludes today; days=1 misinterpreted |
| T11 | boundary | §findTrending boundary | findTrending(3, 0) with no star_history records in DB | Returns empty array [] | Throws on empty CTE result; returns null instead of [] |
| T12 | boundary | §findTrending boundary | findTrending(1, 0) — limit=1 | Returns exactly 1 item (the top trending repo) | Off-by-one in LIMIT |
| T13 | boundary | §findTrending boundary | findTrending(10, 100) — offset exceeds total repos | Returns empty array [] | Throws on empty result; returns undefined |
| T14 | error | §recordStarCount error | recordStarCount with repoUrl that does not exist in contents table | Throws DatabaseError (FK violation) | Missing FK constraint; silently inserts orphan row |
| T15 | boundary | §recordStarCount boundary | recordStarCount with stars=0 | Row stored with stars_count=0 | Rejects 0 as invalid; treats 0 as null |
| T16 | boundary | §getGrowth boundary | Insert records for repo-a at day -10 and day -8 (both outside 7-day window) and day 0. Call getGrowth('https://github.com/repo-a', 7). | Returns 0 (only 1 record in 7-day window); old records excluded | Date filter not applied; includes records outside window |
| T17 | boundary | §findTrending boundary | Insert 2 repos: repo-a has growth=50, repo-b has negative growth=-20 (lost stars). Call findTrending(10, 0). | Returns [repo-a(50), repo-b(-20)] — negative growth is valid and ordered below positive | Negative growth filtered out; ABS used instead of raw value |
| T18 | error | §getGrowth error | getGrowth with a repoUrl that exists in contents but has no star_history entries | Returns null | Returns 0; throws; returns undefined instead of null |

**Negative ratio**: 8 negative (T8, T9, T10, T13, T14, T15, T16, T17) / 18 total = 44.4% >= 40%

## TDD Task Decomposition

### Task 1: Define types and write failing tests

**Files**: `src/repositories/trending-repository.test.ts`
**Steps**:
1. Create test file with imports for vitest, Drizzle mock setup
2. Define `TrendingItem` type expectation (repoUrl, weeklyGrowth, latestStars)
3. Define `TrendingRepository` class type expectations (constructor takes DrizzleInstance)
4. Write tests for each row in Test Inventory (T1-T18):
   - T1: recordStarCount inserts a row
   - T2: recordStarCount upserts on same day
   - T3: getGrowth with 7 days of full data returns 50
   - T4: getGrowth with partial data (3 days) returns 30
   - T5: findTrending top 3 of 5 repos
   - T6: findTrending with offset
   - T7: findTrending includes zero-growth repos
   - T8: getGrowth no history returns null
   - T9: getGrowth single record returns 0
   - T10: getGrowth days=1
   - T11: findTrending empty DB returns []
   - T12: findTrending limit=1
   - T13: findTrending offset exceeds count returns []
   - T14: recordStarCount FK violation throws
   - T15: recordStarCount stars=0
   - T16: getGrowth excludes records outside window
   - T17: findTrending negative growth
   - T18: getGrowth repo in contents but no star_history
5. Run: `npx vitest run src/repositories/trending-repository.test.ts`
6. **Expected**: All tests FAIL (TrendingRepository doesn't exist yet)

### Task 2: Implement TrendingRepository

**Files**: `src/repositories/trending-repository.ts`, `src/repositories/index.ts`
**Steps**:
1. Create `TrendingItem` interface with fields: `repoUrl: string`, `weeklyGrowth: number`, `latestStars: number`
2. Implement `TrendingRepository` class with constructor taking `DrizzleInstance`
3. Implement `recordStarCount(repoUrl, stars)`:
   - Compute today as `new Date().toISOString().split('T')[0]`
   - Use `db.insert(starHistory).values(...).onConflictDoUpdate({ target: [starHistory.repoUrl, starHistory.recordedAt], set: { starsCount: stars } })`
4. Implement `getGrowth(repoUrl, days)`:
   - Compute startDate = today minus `days` days
   - Query star_history WHERE repo_url = repoUrl AND recorded_at >= startDate ORDER BY recorded_at ASC
   - If 0 rows: return null
   - If 1 row: return 0
   - Else: return last.starsCount - first.starsCount
5. Implement `findTrending(limit, offset)`:
   - Compute startDate = today minus 7 days
   - Execute CTE-based SQL: partition by repo_url, get earliest and latest stars_count, compute growth
   - ORDER BY weekly_growth DESC, LIMIT, OFFSET
   - Map rows to TrendingItem[]
6. Export `TrendingRepository` and `TrendingItem` from `src/repositories/index.ts`
7. Run: `npx vitest run src/repositories/trending-repository.test.ts`
8. **Expected**: All tests PASS

### Task 3: Coverage Gate

1. Run: `npx vitest run --coverage`
2. Check line >= 90%, branch >= 80%. If below: add tests targeting uncovered branches.
3. Record coverage output.

### Task 4: Refactor

1. Extract date computation helper if duplicated between getGrowth and findTrending
2. Ensure consistent error propagation patterns matching ContentRepository
3. Run: `npx vitest run` — all tests PASS

### Task 5: Mutation Gate

1. Run: `npx stryker run --mutate='src/repositories/trending-repository.ts'`
2. Check mutation score >= 80%. If below: strengthen assertions (exact values, ordering, null vs 0 vs []).
3. Record mutation output.

### Task 6: Create example

1. Create `examples/06-trending-repository.ts`
2. Update `examples/README.md`
3. Run example to verify.

## Verification Checklist

- [x] All verification_steps traced to Interface Contract postconditions (VS-1->recordStarCount+getGrowth, VS-2->getGrowth, VS-3->findTrending)
- [x] All verification_steps traced to Test Inventory rows (VS-1->T3, VS-2->T4, VS-3->T5+T6)
- [x] Algorithm pseudocode covers all non-trivial methods (recordStarCount, getGrowth, findTrending)
- [x] Boundary table covers all algorithm parameters (repoUrl, stars, days, limit, offset, startDate, weekly_growth)
- [x] Error handling table covers all Raises entries (FK violation, empty results, single record, connection failure)
- [x] Test Inventory negative ratio >= 40% (44.4%)
- [x] Every skipped section has explicit "N/A — [reason]"
