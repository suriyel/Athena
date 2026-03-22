# Feature Detailed Design: Parameter Validation (Feature #16)

**Date**: 2026-03-22
**Feature**: #16 — Parameter validation
**Priority**: high
**Dependencies**: Feature #1 (Project skeleton — passing)
**Design Reference**: docs/plans/2026-03-22-athena-design.md § 4.1.2, § 4.1.4
**SRS Reference**: FR-001, FR-002, FR-003, FR-004

## Context

ParameterValidator is a shared validation class used by all 3 MCP tools (`search_context`, `get_trending`, `get_news`) to reject invalid parameters before they reach the business layer. Each method throws an Error with a descriptive message on invalid input, enabling the MCP handler to return structured error responses to the Agent.

## Design Alignment

From § 4.1.2 (Class Diagram) and § 4.1.3 (Sequence Diagram):

```mermaid
classDiagram
    class ParameterValidator {
        +validatePagination(limit: number, offset: number): void
        +validateQuery(query: string): void
        +validateSource(source: string, validSources: string[]): void
        +validateType(type: string, validTypes: string[]): void
    }

    McpServerSetup --> ParameterValidator : validates
```

```mermaid
sequenceDiagram
    participant Agent as OpenClaw Agent
    participant MCP as MCP Handler
    participant Val as ParameterValidator
    participant QS as QueryService

    Agent->>MCP: search_context(query, limit, offset)
    MCP->>Val: validatePagination(limit, offset)
    alt Invalid params
        Val-->>MCP: throw InvalidParamError
        MCP-->>Agent: MCP Error Response
    end
    MCP->>Val: validateQuery(query)
    MCP->>QS: searchContext(query, limit, offset)
```

- **Key classes**: `ParameterValidator` — four static-style validation methods, no state
- **Interaction flow**: MCP Handler calls ParameterValidator before delegating to QueryService. On validation failure, error propagates back as MCP error response.
- **Third-party deps**: None — pure TypeScript, no external libraries
- **Deviations**: None

## SRS Requirement

### FR-001: Unified Semantic Search (validation subset)

**EARS**: When the Agent submits a text query via the `search_context` MCP tool, the system shall return the top N most semantically relevant results across all data sources, ranked by embedding cosine similarity.
**Validation-specific acceptance criteria**:
- Given `search_context(query="AI", limit=-1)`, then the system returns an MCP error response: `"invalid parameter: limit must be a positive integer"`
- Given `search_context(query="AI", offset=-1)`, then the system returns an MCP error response: `"invalid parameter: offset must be a non-negative integer"`
- Given `search_context(query="")`, then the system returns an MCP error response: `"invalid parameter: query must be a non-empty string"`

### FR-002: GitHub Trending Projects Query (validation subset)

**EARS**: When the Agent requests trending projects via the `get_trending` MCP tool, the system shall return repositories ranked by weekly star growth rate.
**Validation-specific acceptance criteria**:
- Given `get_trending(limit=-1)`, then the system returns an MCP error response: `"invalid parameter: limit must be a positive integer"`
- Given `get_trending(offset=-5)`, then the system returns an MCP error response: `"invalid parameter: offset must be a non-negative integer"`

### FR-003: News Query (validation subset)

**EARS**: When the Agent requests latest news via the `get_news` MCP tool, the system shall return structured news entries filtered by date, optionally filtered by source.
**Validation-specific acceptance criteria**:
- Given `get_news(source="nonexistent_source")`, then the system returns an MCP error response: `"invalid parameter: unknown source 'nonexistent_source'"`
- Given `get_news(limit=-1)`, then the system returns an MCP error response: `"invalid parameter: limit must be a positive integer"`

### FR-004: Model Updates Query (validation subset)

**EARS**: When the Agent requests model updates via the `get_news` MCP tool with type filter, the system shall return updates from AI model vendor official blogs.
**Validation-specific acceptance criteria**:
- Given `get_news(type="invalid_type")`, then the system returns an MCP error response: `"invalid parameter: unknown type 'invalid_type'"`
- Given `get_news(type="model_updates", source="unknown_vendor")`, then the system returns an MCP error response: `"invalid parameter: unknown source 'unknown_vendor'"`

## Component Data-Flow Diagram

> N/A — single-class feature with four pure validation methods and no I/O. See Interface Contract below.

## Interface Contract

| Method | Signature | Preconditions | Postconditions | Raises |
|--------|-----------|---------------|----------------|--------|
| `validatePagination` | `validatePagination(limit: number, offset: number): void` | `limit` and `offset` are provided as numbers (may be undefined for defaults) | If `limit` is undefined, defaults to 10. If `offset` is undefined, defaults to 0. Returns void when limit > 0 (positive integer) and offset >= 0 (non-negative integer). | `Error("invalid parameter: limit must be a positive integer")` when limit <= 0 or non-integer; `Error("invalid parameter: offset must be a non-negative integer")` when offset < 0 or non-integer |
| `validateQuery` | `validateQuery(query: string): void` | `query` is provided as a string (may be empty) | Returns void when query is a non-empty string after trimming | `Error("invalid parameter: query must be a non-empty string")` when query is empty, whitespace-only, or not a string |
| `validateSource` | `validateSource(source: string, validSources: string[]): void` | `source` is a string; `validSources` is a non-empty array of allowed source names | Returns void when `source` exists in `validSources` | `Error("invalid parameter: unknown source '<source>'")` when source is not in validSources |
| `validateType` | `validateType(type: string, validTypes: string[]): void` | `type` is a string; `validTypes` is a non-empty array of allowed type names | Returns void when `type` exists in `validTypes` | `Error("invalid parameter: unknown type '<type>'")` when type is not in validTypes |

**Design rationale**:
- Each method throws on invalid input rather than returning a result object — the MCP handler wraps these in try/catch to produce MCP error responses
- `validatePagination` defaults limit to 10 and offset to 0 when undefined, matching the SRS default behavior for all 3 tools
- Methods are stateless and can be implemented as static methods or standalone functions
- `validateSource` and `validateType` receive the valid list as a parameter rather than hardcoding, keeping the validator decoupled from specific data source configuration

## Internal Sequence Diagram

> N/A — single-class implementation with four independent validation methods. Each method performs a guard check and either returns void or throws. Error paths documented in Algorithm error handling tables below.

## Algorithm / Core Logic

### validatePagination

#### Flow Diagram

```mermaid
flowchart TD
    A[Start: limit, offset] --> B{limit undefined?}
    B -->|Yes| C[limit = 10]
    B -->|No| C2[keep limit]
    C --> D{offset undefined?}
    C2 --> D
    D -->|Yes| E[offset = 0]
    D -->|No| E2[keep offset]
    E --> F{limit is integer AND limit > 0?}
    E2 --> F
    F -->|No| G[throw: limit must be a positive integer]
    F -->|Yes| H{offset is integer AND offset >= 0?}
    H -->|No| I[throw: offset must be a non-negative integer]
    H -->|Yes| J[return void]
```

#### Pseudocode

```
FUNCTION validatePagination(limit: number | undefined, offset: number | undefined): void
  // Step 1: Apply defaults
  IF limit IS undefined THEN limit = 10
  IF offset IS undefined THEN offset = 0

  // Step 2: Validate limit — must be a positive integer
  IF NOT Number.isInteger(limit) OR limit <= 0 THEN
    THROW Error("invalid parameter: limit must be a positive integer")
  END

  // Step 3: Validate offset — must be a non-negative integer
  IF NOT Number.isInteger(offset) OR offset < 0 THEN
    THROW Error("invalid parameter: offset must be a non-negative integer")
  END

  RETURN void
END
```

#### Boundary Decisions

| Parameter | Min | Max | Undefined | At boundary |
|-----------|-----|-----|-----------|-------------|
| `limit` | 1 (valid) | No upper bound | Defaults to 10 | limit=0 throws; limit=1 passes |
| `offset` | 0 (valid) | No upper bound | Defaults to 0 | offset=-1 throws; offset=0 passes |

#### Error Handling

| Condition | Detection | Response | Recovery |
|-----------|-----------|----------|----------|
| limit <= 0 | `limit <= 0` check | `Error("invalid parameter: limit must be a positive integer")` | Caller catches and returns MCP error |
| limit is not integer | `!Number.isInteger(limit)` | `Error("invalid parameter: limit must be a positive integer")` | Caller catches and returns MCP error |
| offset < 0 | `offset < 0` check | `Error("invalid parameter: offset must be a non-negative integer")` | Caller catches and returns MCP error |
| offset is not integer | `!Number.isInteger(offset)` | `Error("invalid parameter: offset must be a non-negative integer")` | Caller catches and returns MCP error |

### validateQuery

#### Flow Diagram

```mermaid
flowchart TD
    A[Start: query] --> B{typeof query === 'string' AND query.trim().length > 0?}
    B -->|No| C[throw: query must be a non-empty string]
    B -->|Yes| D[return void]
```

#### Pseudocode

```
FUNCTION validateQuery(query: string): void
  // Step 1: Check query is a non-empty string
  IF typeof query !== 'string' OR query.trim().length === 0 THEN
    THROW Error("invalid parameter: query must be a non-empty string")
  END

  RETURN void
END
```

#### Boundary Decisions

| Parameter | Min | Max | Empty/Null | At boundary |
|-----------|-----|-----|------------|-------------|
| `query` | Single char "a" (valid) | No upper bound | "" throws; " " (whitespace) throws | "a" passes; "" throws |

#### Error Handling

| Condition | Detection | Response | Recovery |
|-----------|-----------|----------|----------|
| Empty string | `query.trim().length === 0` | `Error("invalid parameter: query must be a non-empty string")` | Caller catches and returns MCP error |
| Whitespace-only | `query.trim().length === 0` | `Error("invalid parameter: query must be a non-empty string")` | Caller catches and returns MCP error |
| Non-string type | `typeof query !== 'string'` | `Error("invalid parameter: query must be a non-empty string")` | Caller catches and returns MCP error |

### validateSource

#### Flow Diagram

```mermaid
flowchart TD
    A[Start: source, validSources] --> B{validSources.includes source?}
    B -->|No| C["throw: unknown source '<source>'"]
    B -->|Yes| D[return void]
```

#### Pseudocode

```
FUNCTION validateSource(source: string, validSources: string[]): void
  // Step 1: Check source exists in the valid list
  IF NOT validSources.includes(source) THEN
    THROW Error("invalid parameter: unknown source '" + source + "'")
  END

  RETURN void
END
```

#### Boundary Decisions

| Parameter | Min | Max | Empty/Null | At boundary |
|-----------|-----|-----|------------|-------------|
| `source` | Valid source name | Valid source name | Empty string not in validSources — throws | Exact match passes; case mismatch throws |
| `validSources` | 1 element | No upper bound | Empty array — all sources throw | Single-element array: only that one passes |

#### Error Handling

| Condition | Detection | Response | Recovery |
|-----------|-----------|----------|----------|
| Unknown source | `!validSources.includes(source)` | `Error("invalid parameter: unknown source '<source>'")` | Caller catches and returns MCP error |
| Empty validSources array | All sources fail includes check | `Error("invalid parameter: unknown source '<source>'")` | Caller catches and returns MCP error |

### validateType

#### Flow Diagram

```mermaid
flowchart TD
    A[Start: type, validTypes] --> B{validTypes.includes type?}
    B -->|No| C["throw: unknown type '<type>'"]
    B -->|Yes| D[return void]
```

#### Pseudocode

```
FUNCTION validateType(type: string, validTypes: string[]): void
  // Step 1: Check type exists in the valid list
  IF NOT validTypes.includes(type) THEN
    THROW Error("invalid parameter: unknown type '" + type + "'")
  END

  RETURN void
END
```

#### Boundary Decisions

| Parameter | Min | Max | Empty/Null | At boundary |
|-----------|-----|-----|------------|-------------|
| `type` | Valid type name | Valid type name | Empty string not in validTypes — throws | Exact match passes; case mismatch throws |
| `validTypes` | 1 element | No upper bound | Empty array — all types throw | Single-element array: only that one passes |

#### Error Handling

| Condition | Detection | Response | Recovery |
|-----------|-----------|----------|----------|
| Unknown type | `!validTypes.includes(type)` | `Error("invalid parameter: unknown type '<type>'")` | Caller catches and returns MCP error |
| Empty validTypes array | All types fail includes check | `Error("invalid parameter: unknown type '<type>'")` | Caller catches and returns MCP error |

## State Diagram

> N/A — stateless feature. All methods are pure functions with no retained state.

## Test Inventory

| ID | Category | Traces To | Input / Setup | Expected | Kills Which Bug? |
|----|----------|-----------|---------------|----------|-----------------|
| T01 | happy path | FR-001, VS-1 | `validatePagination(10, 0)` | void (no throw) | Missing default-value acceptance |
| T02 | happy path | FR-001 | `validatePagination(5, 10)` | void (no throw) | Rejecting valid pagination |
| T03 | happy path | FR-001 | `validatePagination(1, 0)` | void (no throw) | Off-by-one on limit lower bound |
| T04 | happy path | FR-001 | `validatePagination(undefined, undefined)` — defaults applied | void (no throw), limit defaults to 10, offset defaults to 0 | Missing default handling |
| T05 | happy path | FR-001, VS-3 | `validateQuery("AI coding tools")` | void (no throw) | Rejecting valid queries |
| T06 | happy path | FR-003 | `validateSource("hackernews", ["hackernews", "openai"])` | void (no throw) | Rejecting valid source |
| T07 | happy path | FR-004 | `validateType("model_updates", ["news", "model_updates"])` | void (no throw) | Rejecting valid type |
| T08 | error | FR-001, VS-1 | `validatePagination(-1, 0)` | throws `"invalid parameter: limit must be a positive integer"` | Missing negative-limit guard |
| T09 | error | FR-002, VS-2 | `validatePagination(10, -5)` | throws `"invalid parameter: offset must be a non-negative integer"` | Missing negative-offset guard |
| T10 | error | FR-001, VS-3 | `validateQuery("")` | throws `"invalid parameter: query must be a non-empty string"` | Missing empty-query guard |
| T11 | error | FR-003, VS-4 | `validateSource("nonexistent", ["hackernews", "openai"])` | throws `"invalid parameter: unknown source 'nonexistent'"` | Missing unknown-source guard |
| T12 | error | FR-004 | `validateType("invalid_type", ["news", "model_updates"])` | throws `"invalid parameter: unknown type 'invalid_type'"` | Missing unknown-type guard |
| T13 | error | FR-001 | `validatePagination(-1, -5)` | throws `"invalid parameter: limit must be a positive integer"` (limit checked first) | Missing combined invalid check |
| T14 | error | FR-001 | `validateQuery("   ")` | throws `"invalid parameter: query must be a non-empty string"` | Missing whitespace-only guard |
| T15 | error | FR-001 | `validatePagination(1.5, 0)` | throws `"invalid parameter: limit must be a positive integer"` | Missing non-integer limit guard |
| T16 | error | FR-002 | `validatePagination(10, 2.7)` | throws `"invalid parameter: offset must be a non-negative integer"` | Missing non-integer offset guard |
| T17 | boundary | §Algorithm boundary | `validatePagination(0, 0)` | throws `"invalid parameter: limit must be a positive integer"` | Off-by-one: limit=0 should fail |
| T18 | boundary | §Algorithm boundary | `validatePagination(1, 0)` | void (no throw) | Off-by-one: limit=1 is the minimum valid |
| T19 | boundary | §Algorithm boundary | `validatePagination(10, -1)` | throws `"invalid parameter: offset must be a non-negative integer"` | Off-by-one: offset=-1 should fail |
| T20 | boundary | §Algorithm boundary | `validatePagination(10, 0)` | void (no throw) | Off-by-one: offset=0 is the minimum valid |
| T21 | boundary | §Algorithm boundary | `validateQuery("a")` | void (no throw) | Single-char query should be valid |
| T22 | boundary | §Algorithm boundary | `validateSource("x", [])` | throws `"invalid parameter: unknown source 'x'"` | Empty validSources not handled |
| T23 | boundary | §Algorithm boundary | `validateType("x", [])` | throws `"invalid parameter: unknown type 'x'"` | Empty validTypes not handled |
| T24 | boundary | §Algorithm boundary | `validateSource("only", ["only"])` | void (no throw) | Single-element validSources array |
| T25 | boundary | §Algorithm boundary | `validateType("only", ["only"])` | void (no throw) | Single-element validTypes array |
| T26 | error | FR-004 | `validateSource("unknown_vendor", ["openai", "anthropic", "google", "meta"])` | throws `"invalid parameter: unknown source 'unknown_vendor'"` | Missing model-vendor source validation |
| T27 | error | FR-003 | `validatePagination(0, 10)` | throws `"invalid parameter: limit must be a positive integer"` | Zero limit with non-zero offset |

**Negative test ratio**: 14 negative/error + 5 boundary-error = 19 out of 27 total = **70%** (exceeds 40% minimum).

## Tasks

### Task 1: Write failing tests
**Files**: `src/server/parameter-validator.test.ts`
**Steps**:
1. Create test file with imports for `describe`, `it`, `expect` from vitest
2. Import `ParameterValidator` from `./parameter-validator`
3. Write test cases for each row in Test Inventory (T01–T27):
   - `describe('validatePagination')` with happy-path tests (T01–T04), error tests (T08–T09, T13, T15–T16), boundary tests (T17–T20, T27)
   - `describe('validateQuery')` with happy-path test (T05), error tests (T10, T14), boundary test (T21)
   - `describe('validateSource')` with happy-path test (T06), error tests (T11, T26), boundary tests (T22, T24)
   - `describe('validateType')` with happy-path test (T07), error test (T12), boundary tests (T23, T25)
4. Run: `npx vitest run src/server/parameter-validator.test.ts`
5. **Expected**: All tests FAIL (module not found or methods not implemented)

### Task 2: Implement minimal code
**Files**: `src/server/parameter-validator.ts`
**Steps**:
1. Create `ParameterValidator` class with four public methods following Algorithm pseudocode:
   - `validatePagination(limit?: number, offset?: number): void` — apply defaults (10, 0), check `Number.isInteger` and bounds, throw on invalid
   - `validateQuery(query: string): void` — check `typeof` and `trim().length`, throw on invalid
   - `validateSource(source: string, validSources: string[]): void` — check `includes`, throw with interpolated source name
   - `validateType(type: string, validTypes: string[]): void` — check `includes`, throw with interpolated type name
2. Export the class as named export
3. Run: `npx vitest run src/server/parameter-validator.test.ts`
4. **Expected**: All tests PASS

### Task 3: Coverage Gate
1. Run: `npx vitest run --coverage src/server/parameter-validator.test.ts`
2. Check thresholds: line >= 90%, branch >= 80%
3. If below: return to Task 1, add tests for uncovered branches.
4. Record coverage output as evidence.

### Task 4: Refactor
1. Review for code clarity: ensure error messages match SRS wording exactly
2. Ensure consistent parameter ordering (limit before offset checks)
3. Run full test suite: `npx vitest run src/server/parameter-validator.test.ts`
4. All tests PASS.

### Task 5: Mutation Gate
1. Run: `npx stryker run --mutate='src/server/parameter-validator.ts'`
2. Check threshold: mutation score >= 80%
3. If below: add stronger assertions (exact error message matching, boundary assertions).
4. Record mutation output as evidence.

### Task 6: Create example
1. Create `examples/16-parameter-validation.ts`
2. Demonstrate calling each validate method with valid and invalid inputs, catching thrown errors
3. Run example to verify: `npx tsx examples/16-parameter-validation.ts`

## Verification Checklist
- [x] All verification_steps traced to Interface Contract postconditions
  - VS-1 (limit=-1) → validatePagination Raises → T08
  - VS-2 (offset=-5) → validatePagination Raises → T09
  - VS-3 (query='') → validateQuery Raises → T10
  - VS-4 (source='nonexistent') → validateSource Raises → T11
- [x] All verification_steps traced to Test Inventory rows
  - VS-1 → T08; VS-2 → T09; VS-3 → T10; VS-4 → T11
- [x] Algorithm pseudocode covers all non-trivial methods (4 of 4)
- [x] Boundary table covers all algorithm parameters
- [x] Error handling table covers all Raises entries
- [x] Test Inventory negative ratio >= 40% (70%)
- [x] Every skipped section has explicit "N/A — [reason]"
