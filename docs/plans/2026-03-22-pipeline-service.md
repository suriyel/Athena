# Feature Detailed Design: PipelineService (Feature #12)

**Date**: 2026-03-22
**Feature**: #12 — PipelineService (FR-005)
**Priority**: high
**Dependencies**: #5 ContentRepository, #7 EmbeddingService, #8 SourceAdapter + Registry, #9 Normalizer, #10 URL dedup, #11 Semantic dedup
**Design Reference**: docs/plans/2026-03-22-athena-design.md § 4.2
**SRS Reference**: FR-005

## Context

PipelineService orchestrates the daily data collection pipeline: it iterates enabled source adapters, fetches raw data with retry logic, normalizes items, deduplicates by URL and semantics, generates embeddings, and stores results. It logs a summary to the pipeline_runs table. A node-cron scheduler triggers the pipeline at a configurable time.

## Design Alignment

### Class Diagram (from §4.2.2)

```mermaid
classDiagram
    class PipelineService {
        -adapterRegistry: SourceAdapterRegistry
        -contentRepo: ContentRepository
        -embeddingService: EmbeddingService
        -retryPolicy: RetryPolicy
        -logger: Logger
        +runDaily(): Promise~PipelineRunSummary~
        -processSource(adapter: SourceAdapter, config: SourceConfig): Promise~SourceResult~
        -normalizeItem(raw: RawItem, source: string): NormalizedItem
        -checkUrlDuplicate(url: string): Promise~boolean~
        -checkSemanticDuplicate(embedding: number[]): Promise~boolean~
    }

    class RetryPolicy {
        -maxRetries: number
        -baseDelay: number
        -logger: Logger
        +execute~T~(fn: () => Promise~T~): Promise~T~
    }

    PipelineService --> SourceAdapterRegistry : gets adapters
    PipelineService --> ContentRepository : stores data
    PipelineService --> EmbeddingService : generates embeddings
    PipelineService --> RetryPolicy : wraps fetch calls
```

### Flow Diagram (from §4.2.3)

```mermaid
flowchart TD
    A(["Start: Cron Trigger"]) --> B[Get Enabled Adapters from Registry]
    B --> C[Initialize PipelineRun record]
    C --> D[Select Next Adapter]
    D --> E[RetryPolicy.execute: adapter.fetch]
    E --> F{Fetch Success?}
    F -- NO --> G[Log Error, Mark Source Failed]
    F -- YES --> H[For Each RawItem]
    H --> I[Normalize to NormalizedItem]
    I --> J{URL Exists in DB?}
    J -- YES --> K[Log: duplicate URL, skip]
    J -- NO --> L[Generate Embedding]
    L --> M{Embedding Success?}
    M -- NO --> N[Store with status=pending]
    M -- YES --> O{Semantic Similar > Threshold?}
    O -- YES --> P[Log: semantic duplicate, discard]
    O -- NO --> Q[Store with status=completed]
    G --> R{More Adapters?}
    K --> R
    N --> R
    P --> R
    Q --> R
    R -- YES --> D
    R -- NO --> S[Update PipelineRun Summary]
    S --> T(["End: Pipeline Complete"])
```

### Design Notes (from §4.2.4)

- Pipeline processes sources sequentially to avoid overwhelming external sites
- URL dedup check happens before embedding generation (saves API calls)
- Semantic dedup happens after embedding generation (requires vector comparison)
- The `embedding_pending` entries are retried in the next pipeline run by querying `embedding_status = 'pending'`
- Dedup threshold is read from config (default 0.85) at pipeline start

- **Key classes**: PipelineService (orchestrator), RetryPolicy (retry with exponential backoff), CronScheduler (node-cron wrapper)
- **Interaction flow**: cron trigger → runDaily() → getEnabledAdapters() → processSource() per adapter → normalize → urlDedup → embed → semanticDedup → store → summary
- **Third-party deps**: node-cron (cron scheduling)
- **Deviations**: none

## SRS Requirement

### FR-005: Scheduled Data Collection

**Priority**: Must
**EARS**: The system shall crawl all configured data sources once per day at a configurable fixed time.
**Acceptance Criteria**:
- Given a configured schedule time of 02:00 UTC, when the clock reaches 02:00 UTC, then the system begins crawling all configured data sources sequentially
- Given a data source fetch fails, when the system retries, then it uses exponential backoff (1s, 4s, 16s) with a maximum of 3 retries
- Given a data source remains unavailable after 3 retries, then the system logs the error and skips to the next data source
- Given all data sources have been processed (success or skipped), then the system logs a summary with counts of success/failure per source

## Component Data-Flow Diagram

```mermaid
flowchart LR
    subgraph External["External (dashed)"]
        style External stroke-dasharray: 5 5
        SAR["SourceAdapterRegistry"]
        CR["ContentRepository"]
        ES["EmbeddingService"]
        UDS["UrlDeduplicationService"]
        SDS["SemanticDeduplicationService"]
        NRM["normalizeItem()"]
        DB[("pipeline_runs table")]
    end

    subgraph PipelineService["PipelineService"]
        RD["runDaily()"]
        PS["processSource()"]
        PI["processItem()"]
    end

    subgraph CronScheduler["CronScheduler"]
        CS["start() / stop()"]
    end

    subgraph RetryPolicy["RetryPolicy"]
        EX["execute(fn)"]
    end

    CS -- "cron tick" --> RD
    RD -- "AdapterWithConfig[]" --> SAR
    RD -- "adapter, config" --> PS
    PS -- "() => adapter.fetch(config)" --> EX
    EX -- "RawItem[]" --> PS
    PS -- "RawItem, sourceType" --> NRM
    NRM -- "NormalizedItem" --> PI
    PI -- "url: string" --> UDS
    UDS -- "DuplicateCheckResult" --> PI
    PI -- "content: string" --> ES
    ES -- "number[]" --> PI
    PI -- "number[]" --> SDS
    SDS -- "SemanticCheckResult" --> PI
    PI -- "InsertContent" --> CR
    RD -- "PipelineRunSummary" --> DB
```

## Interface Contract

| Method | Signature | Preconditions | Postconditions | Raises |
|--------|-----------|---------------|----------------|--------|
| `RetryPolicy.execute` | `execute<T>(fn: () => Promise<T>): Promise<T>` | fn is an async function | Returns fn result on success; retries up to maxRetries with exponential backoff (baseDelay * 4^attempt) | Throws last error after maxRetries+1 failures |
| `PipelineService.runDaily` | `runDaily(): Promise<PipelineRunSummary>` | Dependencies injected, DB accessible | Returns summary with sourcesSuccess, sourcesFailed, itemsAdded, itemsSkipped; pipeline_runs record inserted | Never throws — catches all adapter errors, logs them |
| `PipelineService.processSource` | `processSource(adapter: SourceAdapter, config: SourceConfig): Promise<SourceResult>` | adapter and config are valid | Returns SourceResult with itemsAdded, itemsSkipped counts | Never throws — wraps errors as SourceResult with error field |
| `PipelineService.processItem` | `processItem(item: NormalizedItem): Promise<ItemResult>` | item is a valid NormalizedItem | Returns ItemResult: 'added', 'skipped_url_dup', 'skipped_semantic_dup', or 'added_pending_embedding' | Never throws — catches embedding errors gracefully |
| `CronScheduler.start` | `start(): void` | Valid cron expression, callback set | Registers cron job that calls callback at scheduled time | Throws if cron expression is invalid |
| `CronScheduler.stop` | `stop(): void` | CronScheduler has been started | Stops the cron job | N/A |

**Design rationale**:
- Exponential backoff uses factor 4 (1s, 4s, 16s) per SRS FR-005 acceptance criteria
- runDaily never throws to ensure partial results are always persisted
- processItem returns status enum rather than boolean for richer summary reporting

## Internal Sequence Diagram

```mermaid
sequenceDiagram
    participant Cron as CronScheduler
    participant PS as PipelineService
    participant RP as RetryPolicy
    participant SAR as SourceAdapterRegistry
    participant Adapter as SourceAdapter
    participant Norm as normalizeItem
    participant UDS as UrlDeduplicationService
    participant ES as EmbeddingService
    participant SDS as SemanticDeduplicationService
    participant CR as ContentRepository
    participant DB as pipeline_runs

    Cron->>PS: runDaily()
    PS->>SAR: getEnabledAdapters()
    SAR-->>PS: AdapterWithConfig[]
    PS->>DB: INSERT pipeline_run (status=running)

    loop Each AdapterWithConfig
        PS->>PS: processSource(adapter, config)
        PS->>RP: execute(() => adapter.fetch(config))
        alt Fetch succeeds
            RP->>Adapter: fetch(config)
            Adapter-->>RP: RawItem[]
            RP-->>PS: RawItem[]
            loop Each RawItem
                PS->>Norm: normalizeItem(raw, sourceType)
                Norm-->>PS: NormalizedItem
                PS->>PS: processItem(item)
                PS->>UDS: checkDuplicate(item.url)
                alt URL duplicate
                    UDS-->>PS: {isDuplicate: true}
                    Note over PS: skip, increment itemsSkipped
                else URL unique
                    UDS-->>PS: {isDuplicate: false}
                    PS->>ES: generateEmbedding(item.content)
                    alt Embedding succeeds
                        ES-->>PS: number[]
                        PS->>SDS: checkSemantic(embedding)
                        alt Semantic duplicate
                            SDS-->>PS: {isDuplicate: true}
                            Note over PS: skip, increment itemsSkipped
                        else Unique
                            SDS-->>PS: {isDuplicate: false}
                            PS->>CR: insert({...item, embedding, embeddingStatus: 'completed'})
                            Note over PS: increment itemsAdded
                        end
                    else Embedding fails
                        ES-->>PS: throws error
                        PS->>CR: insert({...item, embeddingStatus: 'pending'})
                        Note over PS: increment itemsAdded
                    end
                end
            end
        else Fetch fails after retries
            RP-->>PS: throws error
            Note over PS: log error, increment sourcesFailed
        end
    end

    PS->>DB: UPDATE pipeline_run (status=completed, counters)
    PS-->>Cron: PipelineRunSummary
```

## Algorithm / Core Logic

### RetryPolicy.execute

#### Flow Diagram

```mermaid
flowchart TD
    A[Start: attempt = 0] --> B[Call fn]
    B --> C{Success?}
    C -->|Yes| D[Return result]
    C -->|No| E{attempt < maxRetries?}
    E -->|Yes| F["delay = baseDelay * 4^attempt"]
    F --> G[Sleep delay ms]
    G --> H[attempt++]
    H --> B
    E -->|No| I[Throw last error]
```

#### Pseudocode

```
FUNCTION execute<T>(fn: () => Promise<T>) -> T
  FOR attempt = 0 TO maxRetries
    TRY
      result = AWAIT fn()
      RETURN result
    CATCH error
      lastError = error
      IF attempt < maxRetries THEN
        delay = baseDelay * (4 ^ attempt)   // 1s, 4s, 16s
        log.warn("Retry attempt ${attempt+1}/${maxRetries}, delay ${delay}ms")
        AWAIT sleep(delay)
      END IF
  END FOR
  THROW lastError
END
```

#### Boundary Decisions

| Parameter | Min | Max | Empty/Null | At boundary |
|-----------|-----|-----|------------|-------------|
| maxRetries | 0 (no retries, just 1 attempt) | 10 (practical limit) | N/A (number) | maxRetries=0: fn called once, no retry on failure |
| baseDelay | 1 (1ms) | 60000 (60s) | N/A | baseDelay=1: delays are 1ms, 4ms, 16ms |
| fn | N/A | N/A | throws TypeError | fn that always throws: exhausts retries then throws |

#### Error Handling

| Condition | Detection | Response | Recovery |
|-----------|-----------|----------|----------|
| fn throws on every attempt | catch block, attempt >= maxRetries | Throw the last caught error | Caller (processSource) catches and marks source failed |
| fn throws then succeeds | catch block, attempt < maxRetries | Retry after delay | Return successful result |

### PipelineService.runDaily

#### Flow Diagram

```mermaid
flowchart TD
    A[Start] --> B[Get enabled adapters]
    B --> C[Create pipeline_run record]
    C --> D{Adapters empty?}
    D -->|Yes| E[Update run: completed, all zeros]
    D -->|No| F[For each adapter+config]
    F --> G[processSource adapter config]
    G --> H{Source succeeded?}
    H -->|Yes| I[sourcesSuccess++ accumulate items]
    H -->|No| J[sourcesFailed++]
    I --> K{More adapters?}
    J --> K
    K -->|Yes| F
    K -->|No| E
    E --> L[Update pipeline_run completed]
    L --> M[Log summary]
    M --> N[Return PipelineRunSummary]
```

#### Pseudocode

```
FUNCTION runDaily() -> PipelineRunSummary
  adapters = AWAIT adapterRegistry.getEnabledAdapters()
  runRecord = AWAIT insertPipelineRun(startedAt=now, status='running')

  summary = { sourcesSuccess: 0, sourcesFailed: 0, itemsAdded: 0, itemsSkipped: 0 }

  FOR EACH {adapter, config} IN adapters
    sourceResult = AWAIT processSource(adapter, config)
    IF sourceResult.error THEN
      summary.sourcesFailed++
    ELSE
      summary.sourcesSuccess++
      summary.itemsAdded += sourceResult.itemsAdded
      summary.itemsSkipped += sourceResult.itemsSkipped
    END IF
  END FOR

  AWAIT updatePipelineRun(runRecord.id, status='completed', ...summary)
  log.info("Pipeline completed", summary)
  RETURN summary
END
```

#### Boundary Decisions

| Parameter | Min | Max | Empty/Null | At boundary |
|-----------|-----|-----|------------|-------------|
| adapters | 0 adapters | unbounded | Empty array: returns summary with all zeros | 1 adapter: single source processed |

#### Error Handling

| Condition | Detection | Response | Recovery |
|-----------|-----------|----------|----------|
| getEnabledAdapters fails | try/catch | Log error, return summary with all zeros, update run as 'failed' | Caller (cron) does nothing; next cron tick retries |
| DB insert/update fails for pipeline_run | try/catch | Log error, still return in-memory summary | Summary is returned even if DB logging fails |

### PipelineService.processSource

#### Pseudocode

```
FUNCTION processSource(adapter: SourceAdapter, config: SourceConfig) -> SourceResult
  TRY
    rawItems = AWAIT retryPolicy.execute(() => adapter.fetch(config))
    result = { itemsAdded: 0, itemsSkipped: 0, error: null }

    FOR EACH raw IN rawItems
      normalized = normalizeItem(raw, adapter.type, logger)
      itemResult = AWAIT processItem(normalized)
      IF itemResult.status == 'added' OR itemResult.status == 'added_pending_embedding' THEN
        result.itemsAdded++
      ELSE
        result.itemsSkipped++
      END IF
    END FOR

    RETURN result
  CATCH error
    log.error("Source ${adapter.name} failed after retries", error)
    RETURN { itemsAdded: 0, itemsSkipped: 0, error: error.message }
  END TRY
END
```

### PipelineService.processItem

#### Flow Diagram

```mermaid
flowchart TD
    A[Start: NormalizedItem] --> B[Check URL duplicate]
    B --> C{isDuplicate?}
    C -->|Yes| D["Return 'skipped_url_dup'"]
    C -->|No| E[Generate embedding]
    E --> F{Embedding success?}
    F -->|No| G["Store with embeddingStatus='pending'"]
    G --> H["Return 'added_pending_embedding'"]
    F -->|Yes| I[Check semantic duplicate]
    I --> J{isDuplicate?}
    J -->|Yes| K["Return 'skipped_semantic_dup'"]
    J -->|No| L["Store with embeddingStatus='completed'"]
    L --> M["Return 'added'"]
```

#### Pseudocode

```
FUNCTION processItem(item: NormalizedItem) -> ItemResult
  // Step 1: URL dedup (before embedding — saves API calls)
  urlCheck = AWAIT urlDedup.checkDuplicate(item.url)
  IF urlCheck.isDuplicate THEN
    log.info("duplicate URL skipped", { url: item.url })
    RETURN { status: 'skipped_url_dup' }
  END IF

  // Step 2: Generate embedding
  TRY
    embedding = AWAIT embeddingService.generateEmbedding(item.content)
  CATCH error
    // Embedding failed — store without embedding for retry later
    log.warn("Embedding failed, storing as pending", { url: item.url })
    AWAIT contentRepo.insert({
      ...toInsertContent(item),
      embeddingStatus: 'pending'
    })
    RETURN { status: 'added_pending_embedding' }
  END TRY

  // Step 3: Semantic dedup (after embedding)
  semanticCheck = AWAIT semanticDedup.checkSemantic(embedding)
  IF semanticCheck.isDuplicate THEN
    log.info("semantic duplicate detected", { url: item.url, similarity: semanticCheck.similarity })
    RETURN { status: 'skipped_semantic_dup' }
  END IF

  // Step 4: Store with completed embedding
  AWAIT contentRepo.insert({
    ...toInsertContent(item),
    embedding,
    embeddingStatus: 'completed'
  })
  RETURN { status: 'added' }
END
```

#### Boundary Decisions

| Parameter | Min | Max | Empty/Null | At boundary |
|-----------|-----|-----|------------|-------------|
| item.content | "" (empty string) | unbounded | Empty: embedding may fail or return zero vector | Short content: embedding proceeds normally |
| item.url | valid URL | valid URL | N/A (required field) | N/A |

#### Error Handling

| Condition | Detection | Response | Recovery |
|-----------|-----------|----------|----------|
| URL dedup check fails (DB error) | try/catch in processItem | Log error, treat as non-duplicate (proceed) | Pipeline continues |
| Embedding generation fails | try/catch | Store with embeddingStatus='pending' | Next pipeline run retries pending items |
| Semantic dedup check fails (DB error) | try/catch | Log error, treat as non-duplicate (store) | Pipeline continues |
| Content insert fails (DB error) | try/catch | Log error, return 'error' status | Pipeline continues to next item |

### CronScheduler

#### Pseudocode

```
CLASS CronScheduler
  CONSTRUCTOR(schedule: string, callback: () => Promise<void>, logger: Logger)
    this.schedule = schedule
    this.callback = callback
    this.logger = logger
    this.job = null

  FUNCTION start()
    IF !cron.validate(this.schedule) THEN
      THROW Error("Invalid cron expression: ${this.schedule}")
    END IF
    this.job = cron.schedule(this.schedule, async () => {
      log.info("Pipeline cron triggered")
      TRY
        AWAIT this.callback()
      CATCH error
        log.error("Pipeline run failed", error)
      END TRY
    })
    log.info("Cron scheduled", { schedule: this.schedule })
  END

  FUNCTION stop()
    IF this.job THEN
      this.job.stop()
      this.job = null
    END IF
  END
END
```

## State Diagram

```mermaid
stateDiagram-v2
    [*] --> running: runDaily() called
    running --> completed: all sources processed
    running --> failed: fatal error (e.g., DB unreachable for pipeline_run)

    state running {
        [*] --> processing_source
        processing_source --> processing_source: next adapter
        processing_source --> [*]: no more adapters
    }
```

## Test Inventory

| ID | Category | Traces To | Input / Setup | Expected | Kills Which Bug? |
|----|----------|-----------|---------------|----------|-----------------|
| A1 | happy path | VS-1, FR-005 AC-4 | 2 adapters: A returns 3 items, B returns 2 items; no duplicates, embeddings succeed | summary: sourcesSuccess=2, sourcesFailed=0, itemsAdded=5, itemsSkipped=0 | Missing iteration over all adapters |
| A2 | happy path | VS-1, FR-005 AC-1 | 1 adapter returns 3 items, 1 has duplicate URL | summary: itemsAdded=2, itemsSkipped=1 | URL dedup not called before embedding |
| A3 | happy path | VS-3 | Cron schedule '0 2 * * *' | CronScheduler registers job with correct expression | Cron not registered |
| B1 | error | VS-1, FR-005 AC-2 | Adapter fails on all attempts | RetryPolicy retries 3 times with delays 1s, 4s, 16s then throws | Wrong backoff formula or wrong retry count |
| B2 | error | VS-1, FR-005 AC-3 | 2 adapters: A fails after retries, B succeeds with 2 items | summary: sourcesSuccess=1, sourcesFailed=1, itemsAdded=2 | Failed source stops entire pipeline |
| B3 | error | §Interface Contract processItem Raises | Embedding service throws | Item stored with embeddingStatus='pending', itemsAdded increments | Missing embedding error handling |
| B4 | error | §Interface Contract processItem | Semantic dedup finds similarity > threshold | Item skipped, itemsSkipped increments | Semantic dedup check skipped |
| C1 | boundary | §Algorithm runDaily boundary | 0 enabled adapters | summary: all zeros, pipeline_run record created with 'completed' | No adapters causes crash |
| C2 | boundary | §Algorithm RetryPolicy boundary | maxRetries=0 (edge: single attempt, no retry) | fn called once, throws on failure | Off-by-one in retry loop |
| C3 | boundary | §Algorithm processSource | Adapter returns empty RawItem[] | SourceResult: itemsAdded=0, itemsSkipped=0, error=null | Empty array crashes forEach |
| C4 | boundary | §Algorithm processItem | Item with content that produces embedding near threshold | Stored if below threshold, skipped if above | Threshold comparison off (< vs <=) |
| D1 | state | §State Diagram | runDaily starts, all succeed | pipeline_run transitions: running → completed | Status not updated to completed |
| D2 | state | §State Diagram | Adapter registry throws | pipeline_run transitions: running → failed | Fatal error leaves status as running |
| E1 | error | §Algorithm RetryPolicy | fn succeeds on 2nd attempt | 1 retry, then success returned | Retry doesn't return success result |
| E2 | happy path | §Algorithm processItem | Item passes URL dedup, embedding succeeds, passes semantic dedup | Item inserted with embedding and embeddingStatus='completed' | Insert missing embedding field |
| E3 | error | §Interface Contract CronScheduler | Invalid cron expression 'invalid' | start() throws Error | Invalid cron silently ignored |

**Negative test ratio**: 9 error/boundary out of 17 total = 53% (>= 40% threshold met)

## Tasks

### Task 1: Write failing tests
**Files**: `src/services/pipeline-service.test.ts`, `src/services/retry-policy.test.ts`, `src/services/cron-scheduler.test.ts`
**Steps**:
1. Create test files with imports for vi.mock, describe, it, expect
2. Write tests for each row in Test Inventory:
   - RetryPolicy tests: B1, C2, E1 — mock fn, verify retry count/delays/result
   - CronScheduler tests: A3, E3 — mock node-cron, verify schedule/stop
   - PipelineService tests: A1, A2, B2, B3, B4, C1, C3, C4, D1, D2, E2 — mock all dependencies
3. Run: `npx vitest run src/services/pipeline-service.test.ts src/services/retry-policy.test.ts src/services/cron-scheduler.test.ts`
4. **Expected**: All tests FAIL (modules not yet implemented)

### Task 2: Implement minimal code
**Files**: `src/services/retry-policy.ts`, `src/services/cron-scheduler.ts`, `src/services/pipeline-service.ts`
**Steps**:
1. Implement RetryPolicy.execute per Algorithm §5 pseudocode — exponential backoff with factor 4
2. Implement CronScheduler with node-cron per Algorithm §5 CronScheduler pseudocode
3. Implement PipelineService with runDaily, processSource, processItem per Algorithm §5
4. Export types: PipelineRunSummary, SourceResult, ItemResult
5. Run: `npx vitest run src/services/pipeline-service.test.ts src/services/retry-policy.test.ts src/services/cron-scheduler.test.ts`
6. **Expected**: All tests PASS

### Task 3: Coverage Gate
1. Run: `npx vitest run --coverage`
2. Check: line >= 90%, branch >= 80%
3. If below: add tests for uncovered paths, return to Task 1

### Task 4: Refactor
1. Extract toInsertContent helper if duplication found between pending/completed paths
2. Ensure logger context includes adapter name for all pipeline logs
3. Run full test suite: `npx vitest run`

### Task 5: Mutation Gate
1. Run: `npx stryker run --mutate='src/services/pipeline-service.ts,src/services/retry-policy.ts,src/services/cron-scheduler.ts'`
2. Check: mutation score >= 80%
3. If below: add assertions that kill surviving mutants

### Task 6: Create example
1. Create `examples/12-pipeline-service.ts`
2. Update `examples/README.md`
3. Run example to verify

## Verification Checklist
- [x] All verification_steps traced to Interface Contract postconditions
  - VS-1 (adapter success/fail, retry, summary) → runDaily postconditions, RetryPolicy postconditions
  - VS-2 (duplicate URL skipped) → processItem postconditions
  - VS-3 (cron schedule) → CronScheduler.start postconditions
- [x] All verification_steps traced to Test Inventory rows
  - VS-1 → A1, A2, B1, B2
  - VS-2 → A2
  - VS-3 → A3
- [x] Algorithm pseudocode covers all non-trivial methods (RetryPolicy.execute, runDaily, processSource, processItem, CronScheduler)
- [x] Boundary table covers all algorithm parameters
- [x] Error handling table covers all Raises entries
- [x] Test Inventory negative ratio >= 40% (53%)
- [x] Every skipped section has explicit "N/A — [reason]" — no sections skipped
