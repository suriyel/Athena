# Feature Detailed Design: EmbeddingService (DashScope API) (Feature #7)

**Date**: 2026-03-22
**Feature**: #7 — EmbeddingService (DashScope API)
**Priority**: high
**Dependencies**: #3 (Config), #4 (Logger)
**Design Reference**: docs/plans/2026-03-22-athena-design.md § 4.4, § 4.1.2
**SRS Reference**: FR-009 (Embedding Generation), FR-010 (Semantic Search Engine)

## Context

EmbeddingService wraps the Alibaba Tongyi DashScope embedding API, providing single-text and batch embedding generation with retry logic, rate limiting, and error handling. It is consumed by PipelineService (to embed content during crawl) and QueryService (to embed search queries at request time). It is the only component with a direct external HTTP dependency on the DashScope API.

## Design Alignment

**Key classes**: `EmbeddingService` with methods `generateEmbedding`, `generateBatchEmbeddings`, `isAvailable`
**Interaction flow**: PipelineService / QueryService -> EmbeddingService -> DashScope API (HTTPS)
**Third-party deps**: Node.js native `fetch` (or `undici`) for HTTP calls
**Deviations**: Design § 4.4.3 states 1024 dimensions by default, but the DB schema enforces `EMBEDDING_DIMENSION=1536`. We use 1536 to match the schema. The API endpoint uses the OpenAI-compatible format (`https://dashscope.aliyuncs.com/compatible-mode/v1/embeddings`) rather than the raw DashScope endpoint.

From design § 4.1.2 class diagram:
```
class EmbeddingService {
    -apiKey: string
    -apiUrl: string
    -logger: Logger
    +generateEmbedding(text: string): Promise<number[]>
    +generateBatchEmbeddings(texts: string[]): Promise<number[][]>
    +isAvailable(): Promise<boolean>
}
```

From design § 4.4.2 sequence diagram:
```
PipelineService -> EmbeddingService: generateEmbedding(text)
EmbeddingService -> DashScope API: POST /compatible-mode/v1/embeddings
DashScope API -> EmbeddingService: { data: [{ embedding: [...], index: 0 }] }
EmbeddingService -> PipelineService: number[]
```

## SRS Requirement

**FR-009: Embedding Generation** (Must):
- EARS: The system shall generate vector embeddings for all stored content using the configured embedding service.
- Acceptance: calls DashScope with content text and stores the resulting vector; marks as "embedding_pending" on failure and retries next run; skips entries that already have embeddings.

**FR-010: Semantic Search Engine** (Must):
- EARS: When semantic search is requested, the system shall generate an embedding for the query text using the configured embedding service.
- Acceptance: generates query embedding; returns error response "embedding service unavailable" if the service is down.

## Component Data-Flow Diagram

N/A — single-class feature. EmbeddingService is a stateless wrapper around the DashScope HTTP API with no internal sub-components.

## Interface Contract

| Method | Signature | Preconditions | Postconditions | Raises |
|--------|-----------|---------------|----------------|--------|
| `generateEmbedding` | `generateEmbedding(text: string): Promise<number[]>` | `text` is a non-empty string; `apiKey` is configured | Returns a `number[]` vector of dimension 1536; input truncated to 8192 tokens before sending | `EmbeddingUnavailableError` if API returns 5xx, times out, or all retries exhausted on 429 |
| `generateBatchEmbeddings` | `generateBatchEmbeddings(texts: string[]): Promise<number[][]>` | `texts` is a non-empty array of non-empty strings; `apiKey` is configured | Returns `number[][]` with one vector per input text, in the same order as input; texts chunked into groups of 25 per API call with 100ms delay between calls | `EmbeddingUnavailableError` if any chunk API call fails after retries |
| `isAvailable` | `isAvailable(): Promise<boolean>` | `apiKey` is configured | Returns `true` if a lightweight API call succeeds, `false` otherwise | Never throws |

**Design rationale**:
- `generateEmbedding` retries up to 2 times on HTTP 429 (rate limit) with exponential delay before throwing
- `generateBatchEmbeddings` splits input into chunks of 25 (DashScope per-request limit) and inserts a 100ms delay between chunk calls to avoid rate limiting
- `isAvailable` is a health-check method used by the `/health` endpoint (NFR-005); it calls `generateEmbedding` with a short test string and catches all errors
- Input text is truncated to 8192 tokens (model maximum) — approximated as 8192 * 4 = 32768 characters
- The `EmbeddingUnavailableError` custom error class enables callers (PipelineService, QueryService) to distinguish embedding failures from other errors

## Internal Sequence Diagram

N/A — single-class implementation. The external interaction sequence is documented in the design § 4.4.2 sequence diagram. Error paths are documented in the Algorithm section below.

## Algorithm / Core Logic

### generateEmbedding

#### Flow Diagram

```mermaid
flowchart TD
    A["Start: generateEmbedding(text)"] --> B["Truncate text to 8192 tokens (~32768 chars)"]
    B --> C["Build request body: {model, input: [text]}"]
    C --> D["Call DashScope API with retry wrapper"]
    D --> E{Response status?}
    E -->|200| F["Parse response JSON"]
    F --> G["Extract data[0].embedding"]
    G --> H["Return number[]"]
    E -->|429| I{Retry count < 2?}
    I -->|Yes| J["Wait delay (1s * 2^attempt)"]
    J --> D
    I -->|No| K["Throw EmbeddingUnavailableError('rate limit exhausted')"]
    E -->|5xx| L["Throw EmbeddingUnavailableError('service error: {status}')"]
    E -->|Other error / timeout| M["Throw EmbeddingUnavailableError('request failed: {message}')"]
```

#### Pseudocode

```
CONSTANT MAX_RETRIES = 2
CONSTANT BASE_DELAY_MS = 1000
CONSTANT MAX_CHARS = 32768   // ~8192 tokens
CONSTANT API_URL = "https://dashscope.aliyuncs.com/compatible-mode/v1/embeddings"
CONSTANT MODEL = "text-embedding-v3"

FUNCTION generateEmbedding(text: string) -> number[]
  // Step 1: Truncate input
  truncated = text.substring(0, MAX_CHARS)

  // Step 2: Call API with retry
  RETURN callApiWithRetry([truncated]).then(vectors => vectors[0])
END

FUNCTION callApiWithRetry(texts: string[], attempt: number = 0) -> number[][]
  // Step 1: Build request
  body = {
    model: MODEL,
    input: texts
  }

  // Step 2: Send HTTP POST
  TRY
    response = fetch(API_URL, {
      method: "POST",
      headers: {
        "Authorization": "Bearer " + apiKey,
        "Content-Type": "application/json"
      },
      body: JSON.stringify(body)
    })
  CATCH networkError
    logger.error("DashScope request failed", { error: networkError })
    THROW new EmbeddingUnavailableError("request failed: " + networkError.message)
  END

  // Step 3: Handle response status
  IF response.status == 200 THEN
    json = response.json()
    // Sort by index to guarantee order matches input
    sorted = json.data.sort((a, b) => a.index - b.index)
    RETURN sorted.map(item => item.embedding)

  ELSE IF response.status == 429 THEN
    IF attempt < MAX_RETRIES THEN
      delay = BASE_DELAY_MS * 2^attempt
      logger.warn("Rate limited, retrying", { attempt: attempt + 1, delay })
      WAIT delay
      RETURN callApiWithRetry(texts, attempt + 1)
    ELSE
      logger.error("Rate limit retries exhausted")
      THROW new EmbeddingUnavailableError("rate limit exhausted after " + MAX_RETRIES + " retries")
    END

  ELSE IF response.status >= 500 THEN
    logger.error("DashScope server error", { status: response.status })
    THROW new EmbeddingUnavailableError("service error: " + response.status)

  ELSE
    // 4xx other than 429 (e.g., 401 invalid key, 400 bad request)
    logger.error("DashScope client error", { status: response.status })
    THROW new EmbeddingUnavailableError("API error: " + response.status)
  END
END
```

#### Boundary Decisions

| Parameter | Min | Max | Empty/Null | At boundary |
|-----------|-----|-----|------------|-------------|
| text | 1 char | 32768 chars (truncated) | Empty string not allowed (precondition) | 1-char text produces valid embedding; text > 32768 chars silently truncated |
| retry attempt | 0 | 2 | N/A | attempt=0 is first try; attempt=2 is last retry; attempt=3 never reached (throws at 2) |

#### Error Handling

| Condition | Detection | Response | Recovery |
|-----------|-----------|----------|----------|
| HTTP 429 (rate limited) | `response.status === 429` | Retry up to 2 times with exponential backoff (1s, 2s) | If all retries exhausted, throw `EmbeddingUnavailableError` |
| HTTP 5xx (server error) | `response.status >= 500` | Throw `EmbeddingUnavailableError` immediately (no retry) | Caller (PipelineService) marks entry as "embedding_pending" |
| Network error / timeout | `fetch` throws | Throw `EmbeddingUnavailableError` wrapping original error | Caller handles gracefully |
| HTTP 401 (invalid API key) | `response.status === 401` | Throw `EmbeddingUnavailableError` | Operator must fix DASHSCOPE_API_KEY |
| HTTP 400 (bad request) | `response.status === 400` | Throw `EmbeddingUnavailableError` | Likely a bug in request format; logged for debugging |
| Empty API key | Checked at construction or call time | Throw `EmbeddingUnavailableError('API key not configured')` | Operator must set DASHSCOPE_API_KEY |

### generateBatchEmbeddings

#### Flow Diagram

```mermaid
flowchart TD
    A["Start: generateBatchEmbeddings(texts)"] --> B["Truncate each text to 32768 chars"]
    B --> C["Split texts into chunks of 25"]
    C --> D["Initialize results = []"]
    D --> E["For each chunk (index i)"]
    E --> F{i > 0?}
    F -->|Yes| G["Wait 100ms (rate limit delay)"]
    F -->|No| H["Call callApiWithRetry(chunk)"]
    G --> H
    H --> I["Append chunk vectors to results"]
    I --> J{More chunks?}
    J -->|Yes| E
    J -->|No| K["Return results[][]"]
```

#### Pseudocode

```
CONSTANT BATCH_SIZE = 25
CONSTANT BATCH_DELAY_MS = 100

FUNCTION generateBatchEmbeddings(texts: string[]) -> number[][]
  // Step 1: Truncate all inputs
  truncated = texts.map(t => t.substring(0, MAX_CHARS))

  // Step 2: Split into chunks of 25
  chunks = splitIntoChunks(truncated, BATCH_SIZE)

  // Step 3: Process each chunk with delay
  results = []
  FOR i = 0 TO chunks.length - 1
    IF i > 0 THEN
      WAIT BATCH_DELAY_MS   // 100ms delay between API calls
    END
    chunkVectors = callApiWithRetry(chunks[i])
    results.push(...chunkVectors)
  END

  // Step 4: Return all vectors in original order
  RETURN results
END
```

#### Boundary Decisions

| Parameter | Min | Max | Empty/Null | At boundary |
|-----------|-----|-----|------------|-------------|
| texts | 1 element | No hard max | Empty array not allowed (precondition) | 1 text = 1 API call, no delay; 25 texts = 1 API call; 26 texts = 2 API calls with 100ms delay |
| chunk size | 1 | 25 | N/A | Last chunk may have < 25 texts |

#### Error Handling

| Condition | Detection | Response | Recovery |
|-----------|-----------|----------|----------|
| Any chunk API call fails | `callApiWithRetry` throws | Propagate `EmbeddingUnavailableError`; partial results discarded | Caller must retry entire batch or handle individually |
| Empty texts array | `texts.length === 0` | Throw `EmbeddingUnavailableError` or return `[]` | Caller should not pass empty array |

### isAvailable

#### Pseudocode

```
FUNCTION isAvailable() -> boolean
  TRY
    // Use a minimal test string to check API connectivity
    result = generateEmbedding("test")
    RETURN result.length > 0
  CATCH error
    logger.warn("Embedding service unavailable", { error: error.message })
    RETURN false
  END
END
```

#### Error Handling

| Condition | Detection | Response | Recovery |
|-----------|-----------|----------|----------|
| Any error from generateEmbedding | Caught in try/catch | Return `false` | Caller (health check) reports service degraded |

### EmbeddingUnavailableError

```
CLASS EmbeddingUnavailableError EXTENDS Error
  constructor(message: string)
    super(message)
    this.name = "EmbeddingUnavailableError"
  END
END
```

## State Diagram

N/A — stateless feature. EmbeddingService holds no mutable state between calls. Each method call is independent; retry state is local to the `callApiWithRetry` invocation.

## Test Inventory

| ID | Category | Traces To | Input / Setup | Expected | Kills Which Bug? |
|----|----------|-----------|---------------|----------|-----------------|
| T1 | happy path | VS-1, FR-009 | Mock API returns 200 with 1536-dim vector; `generateEmbedding('Hello world')` | Returns `number[]` of length 1536 | Missing response parsing; wrong dimension extraction |
| T2 | happy path | VS-3, FR-009 | Mock API returns 200 for batch; `generateBatchEmbeddings(['a', 'b', 'c'])` | Returns 3 vectors, each of length 1536, in order matching input | Wrong batch response mapping; index ordering bug |
| T3 | happy path | FR-009 | Mock API returns 200; `isAvailable()` | Returns `true` | isAvailable not calling generateEmbedding correctly |
| T4 | happy path | FR-009 | `generateEmbedding` with text longer than 32768 chars | API receives truncated text (32768 chars); returns valid vector | Missing truncation; sends oversized payload |
| T5 | happy path | FR-009 | `generateBatchEmbeddings` with exactly 25 texts | Exactly 1 API call made; returns 25 vectors | Off-by-one in chunk boundary |
| T6 | happy path | FR-009 | `generateBatchEmbeddings` with 26 texts | Exactly 2 API calls made with 100ms delay between them | Missing chunking; delay not applied |
| T7 | happy path | FR-009 | Verify request headers include `Authorization: Bearer <key>` and `Content-Type: application/json` | Request built with correct headers and body format `{model, input}` | Wrong auth header format; missing content type |
| T8 | negative | VS-2, FR-009 | Mock API returns 429 on first call, 200 on second; `generateEmbedding('test')` | Retries once, returns vector from second call | Missing retry logic; wrong retry count |
| T9 | negative | VS-2, FR-009 | Mock API returns 429 on all 3 attempts (initial + 2 retries); `generateEmbedding('test')` | Throws `EmbeddingUnavailableError` with message containing "rate limit" | Infinite retry loop; wrong error type |
| T10 | negative | FR-009 | Mock API returns 500; `generateEmbedding('test')` | Throws `EmbeddingUnavailableError` immediately (no retry) | Retrying on 5xx; wrong error class |
| T11 | negative | FR-009 | Mock API returns 503; `generateEmbedding('test')` | Throws `EmbeddingUnavailableError` immediately | Not handling all 5xx codes |
| T12 | negative | FR-009 | Mock `fetch` throws network error (ECONNREFUSED); `generateEmbedding('test')` | Throws `EmbeddingUnavailableError` wrapping original error | Uncaught network error crashes process |
| T13 | negative | FR-009 | Mock API returns 401 (invalid key); `generateEmbedding('test')` | Throws `EmbeddingUnavailableError` | Silent failure on auth error |
| T14 | negative | FR-009 | API unavailable; `isAvailable()` | Returns `false` (does not throw) | isAvailable throws instead of returning false |
| T15 | negative | FR-009 | `EmbeddingService` constructed with empty apiKey; `generateEmbedding('test')` | Throws `EmbeddingUnavailableError('API key not configured')` | Sends request without auth; 401 at runtime |
| T16 | boundary | VS-2 | Mock API returns 429 then 429 then 200; `generateEmbedding('test')` | Retries twice, returns vector on third attempt | Off-by-one in retry count (stops at 1 instead of 2) |
| T17 | boundary | FR-009 | `generateBatchEmbeddings` with 1 text | Exactly 1 API call, no delay; returns 1 vector | Unnecessary delay for single chunk |
| T18 | boundary | FR-009 | `generateEmbedding` with 1-character text | Returns valid 1536-dim vector | Minimum input rejected |
| T19 | negative | FR-009 | `generateBatchEmbeddings` — second chunk API call fails after first succeeds | Throws `EmbeddingUnavailableError`; partial results not returned | Partial results leak; inconsistent state |
| T20 | negative | FR-009 | Mock API returns 200 but response body has no `data` field | Throws `EmbeddingUnavailableError` or TypeError | Crashes on malformed response without clear error |

**Negative ratio**: 10 negative (T8, T9, T10, T11, T12, T13, T14, T15, T19, T20) / 20 total = 50% >= 40%

## Tasks

### Task 1: Write EmbeddingUnavailableError and failing tests
**Files**: `src/errors/embedding-unavailable-error.ts`, `src/errors/index.ts`, `src/services/embedding-service.test.ts`
**Steps**:
1. Create `EmbeddingUnavailableError` custom error class extending `Error` with `name = 'EmbeddingUnavailableError'`
2. Export from `src/errors/index.ts`
3. Create test file `src/services/embedding-service.test.ts` with imports for vitest
4. Mock `global.fetch` (or the HTTP client used) to control API responses
5. Write tests for each row in Test Inventory (T1-T20):
   - T1: happy path single embedding
   - T2: happy path batch (3 texts)
   - T3: isAvailable returns true
   - T4: truncation of long text
   - T5-T6: batch chunking at boundary (25 vs 26)
   - T7: request format verification
   - T8-T9: retry on 429 (success after retry, exhaustion)
   - T10-T11: 5xx immediate failure
   - T12: network error handling
   - T13: 401 handling
   - T14: isAvailable returns false
   - T15: empty API key
   - T16: boundary retry (429, 429, 200)
   - T17-T18: batch/single boundary
   - T19: partial batch failure
   - T20: malformed response
6. Run: `npx vitest run src/services/embedding-service.test.ts`
7. **Expected**: All tests FAIL (EmbeddingService doesn't exist yet)

### Task 2: Implement EmbeddingService
**Files**: `src/services/embedding-service.ts`, `src/services/index.ts`
**Steps**:
1. Create `EmbeddingService` class with constructor accepting `{ apiKey: string; apiUrl?: string; logger: Logger }`
   - Default `apiUrl` to `https://dashscope.aliyuncs.com/compatible-mode/v1/embeddings`
   - Validate `apiKey` is non-empty; if empty, store flag to throw on method calls
2. Implement private `callApiWithRetry(texts: string[], attempt?: number): Promise<number[][]>`
   - Build request with `{ model: 'text-embedding-v3', input: texts }`
   - Set headers: `Authorization: Bearer ${apiKey}`, `Content-Type: application/json`
   - Handle 200: parse JSON, sort `data` by `index`, return `embedding` arrays
   - Handle 429: if `attempt < 2`, wait `1000 * 2^attempt` ms, recurse; else throw
   - Handle 5xx: throw `EmbeddingUnavailableError` immediately
   - Handle other errors (4xx, network): throw `EmbeddingUnavailableError`
3. Implement `generateEmbedding(text: string): Promise<number[]>`
   - Validate apiKey configured
   - Truncate text to 32768 characters
   - Call `callApiWithRetry([truncated])`
   - Return `result[0]`
4. Implement `generateBatchEmbeddings(texts: string[]): Promise<number[][]>`
   - Validate apiKey configured
   - Truncate each text to 32768 characters
   - Split into chunks of 25
   - Process sequentially with 100ms delay between chunks (skip delay for first chunk)
   - Concatenate and return all vectors
5. Implement `isAvailable(): Promise<boolean>`
   - Try `generateEmbedding('test')`, return `true` if successful
   - Catch all errors, log warning, return `false`
6. Export from `src/services/index.ts`
7. Run: `npx vitest run src/services/embedding-service.test.ts`
8. **Expected**: All tests PASS

### Task 3: Coverage Gate
1. Run: `npx vitest run --coverage`
2. Check `src/services/embedding-service.ts`: line >= 90%, branch >= 80%. If below: add tests targeting uncovered branches.
3. Record coverage output.

### Task 4: Refactor
1. Review for code smells: extract constants, simplify retry logic if needed
2. Ensure consistent error messages include context (status code, attempt number)
3. Ensure logger calls include structured context fields
4. Run: `npx vitest run` — all tests PASS

### Task 5: Mutation Gate
1. Run: `npx stryker run --mutate='src/services/embedding-service.ts'`
2. Check mutation score >= 80%. If below: strengthen assertions (e.g., verify exact retry count, verify delay values, verify error messages).
3. Record mutation output.

### Task 6: Create example
1. Create `examples/07-embedding-service.ts`
2. Update `examples/README.md`
3. Run example to verify.

## Verification Checklist
- [x] All verification_steps traced to Interface Contract postconditions (VS-1 -> generateEmbedding returns 1536-dim vector, VS-2 -> generateEmbedding retries on 429 then throws, VS-3 -> generateBatchEmbeddings returns 3 vectors in single call)
- [x] All verification_steps traced to Test Inventory rows (VS-1 -> T1, VS-2 -> T8+T9+T16, VS-3 -> T2)
- [x] Algorithm pseudocode covers all non-trivial methods (generateEmbedding, generateBatchEmbeddings, isAvailable, callApiWithRetry)
- [x] Boundary table covers all algorithm parameters (text length, retry attempt, batch size, chunk count)
- [x] Error handling table covers all Raises entries (429 retry, 5xx, network error, 401, empty key, malformed response)
- [x] Test Inventory negative ratio >= 40% (50%)
- [x] Every skipped section has explicit "N/A -- [reason]"
