# Feature Detailed Design: Response Size Limiting with AI Summarization (Feature #40)

**Date**: 2026-04-12
**Feature**: #40 — Response Size Limiting with AI Summarization (FR-013)
**Priority**: high
**Dependencies**: #15 (Query Service / MCP Tools), #38 (AI Browser Adapter / MiniMax integration)
**Design Reference**: docs/plans/2026-03-22-athena-design.md § 4.7
**SRS Reference**: FR-013, NFR-006, IFR-010

## Context

A response processing layer that wraps all MCP tool responses. When the estimated token count of a serialized response exceeds a configurable maximum (`MAX_RESPONSE_TOKENS`, default 4000), the system invokes the MiniMax AI API to summarize the content. Falls back to field-level truncation if the AI service is unavailable. This prevents oversized MCP responses from consuming excessive model context window tokens in the consuming Agent.

## Design Alignment

### Design §4.7 — Full Content

#### Overview

A response processing layer that wraps all MCP tool responses. When the estimated token count of a serialized response exceeds a configurable maximum, the system invokes the MiniMax AI API to summarize the content. Falls back to field-level truncation if the AI service is unavailable.

#### Class Diagram

```mermaid
classDiagram
    class ResponseSizeLimiter {
        -maxTokens: number
        -summarizationService: SummarizationService
        -logger: Logger
        +processResponse(toolName: string, response: CallToolResult): Promise~CallToolResult~
        -estimateTokens(text: string): number
        -needsSummarization(response: CallToolResult): boolean
    }

    class SummarizationService {
        -apiKey: string
        -apiUrl: string
        -logger: Logger
        +summarize(jsonContent: string, targetTokens: number): Promise~string~
        -callMiniMaxAPI(messages: MiniMaxMessage[]): Promise~string~
        -isAvailable(): Promise~boolean~
    }

    ResponseSizeLimiter --> SummarizationService : delegates AI calls
```

#### Sequence Diagram — Response Processing

```mermaid
sequenceDiagram
    participant Tool as MCP Tool Handler
    participant RSL as ResponseSizeLimiter
    participant SS as SummarizationService
    participant MM as MiniMax API

    Tool->>RSL: processResponse(toolName, rawResult)
    RSL->>RSL: estimateTokens(JSON.stringify(rawResult))
    alt Tokens <= MAX_RESPONSE_TOKENS
        RSL-->>Tool: rawResult (unchanged)
    else Tokens > MAX_RESPONSE_TOKENS
        RSL->>SS: summarize(jsonContent, targetTokens)
        SS->>SS: isAvailable()
        alt MiniMax available
            SS->>MM: POST /v1/chat/completions (summarize prompt)
            MM-->>SS: summarized JSON string
            SS->>SS: parse and validate response
            SS-->>RSL: summarized content
            RSL->>RSL: attach metadata: {_summarized: true, ...}
            RSL-->>Tool: summarized CallToolResult
        else MiniMax unavailable
            RSL->>RSL: truncateFields(rawResult, targetTokens)
            RSL->>RSL: attach metadata: {_truncated: true, _fallback: "truncation"}
            RSL-->>Tool: truncated CallToolResult
        end
    end
```

#### Flow Diagram — Size Limiting Decision

```mermaid
flowchart TD
    A(["Start: Tool returns raw result"]) --> B["Estimate tokens (chars / 4)"]
    B --> C{tokens <= MAX_RESPONSE_TOKENS?}
    C -- YES --> D["Return result as-is"]
    C -- NO --> E{MiniMax available?}
    E -- YES --> F["Send to MiniMax for summarization"]
    F --> G{Summarization success?}
    G -- YES --> H["Attach _summarized metadata"]
    G -- NO --> I["Fall through to truncation"]
    E -- NO --> I
    I --> J["Truncate long fields + reduce result count"]
    J --> K["Attach _truncated metadata"]
    H --> L(["End: Return processed result"])
    K --> L
    D --> L
```

#### Design Notes

- **Token estimation**: `Math.ceil(jsonString.length / 4)` — conservative estimate for mixed CJK/Latin content.
- **Summarization prompt**: Instructs MiniMax to condense the JSON response while preserving structure, reducing verbose fields, and removing items if necessary.
- **Fallback truncation**: (1) Truncates summary to 100 chars, description to 50 chars; (2) Reduces result array from end; (3) Preserves total count and pagination metadata.
- **Configuration**: `MAX_RESPONSE_TOKENS` env var (default: 4000). Set to `0` for unlimited.
- **Applied to**: `get_news`, `get_trending`, `search_context`, `pipeline_run`, `pipeline_history`.
- **MiniMax API reuse**: Uses same API endpoint and key as AIBrowserAdapter (IFR-009). SummarizationService is a separate class sharing the same API pattern.
- **No new dependencies**: Reuses existing MiniMax API integration pattern.

- **Key classes**: `ResponseSizeLimiter` (src/services/response-size-limiter.ts), `SummarizationService` (src/services/summarization-service.ts)
- **Interaction flow**: MCP tool handler calls `ResponseSizeLimiter.processResponse()` which either passes through, delegates to `SummarizationService.summarize()`, or applies `truncateFields()`.
- **Third-party deps**: No new dependencies. Reuses existing MiniMax API via `fetch` (undici).
- **Deviations**: none

## SRS Requirement

### FR-013: Response Size Limiting with AI Summarization

**Priority**: Must
**EARS (Event-driven)**: When an MCP tool response's estimated token count exceeds a configurable maximum (`MAX_RESPONSE_TOKENS`, default 4000), the system shall invoke an AI summarization service to condense the response content to fit within the limit.
**EARS (Unwanted behavior)**: If the AI summarization service is unavailable when a response exceeds the limit, the system shall fall back to field-level truncation (capping long text fields, reducing result count) and include a warning indicator.
**EARS (Ubiquitous)**: The system shall estimate token count for all MCP tool responses by dividing the JSON-serialized character count by 4.
**Acceptance Criteria**:
- AC-1: Given an MCP tool response with estimated tokens <= MAX_RESPONSE_TOKENS (default 4000), when the response is serialized, then it is returned as-is without modification
- AC-2: Given an MCP tool response with estimated tokens > MAX_RESPONSE_TOKENS, when the response is processed, then the system invokes the AI summarization service to produce a condensed version fitting within the limit
- AC-3: Given a successfully summarized response, when returned to the Agent, then it includes metadata `{ _summarized: true, originalTokenEstimate: N, summarizedTokenEstimate: M, itemsRemoved: K }`
- AC-4: Given the AI summarization service is unavailable, when a response exceeds the limit, then the system truncates long text fields (summary capped at 100 chars, description at 50 chars) and reduces result count to fit within the limit, including `{ _truncated: true, _fallback: "truncation" }`
- AC-5: Given MAX_RESPONSE_TOKENS=8000 is configured via environment variable, when a response of ~6000 tokens is processed, then it is returned as-is
- AC-6: Given the `search_context` tool returns 50 results totaling ~12000 tokens, when MAX_RESPONSE_TOKENS=4000, then the summarized response fits within ~4000 estimated tokens
- AC-7: Given MAX_RESPONSE_TOKENS=0 or unset, when the system starts, then no response size limiting is applied (unlimited)

### NFR-006: Summarization Latency

AI summarization adds <= 10 seconds per response. Measured end-to-end from tool response to summarized response.

### IFR-010: MiniMax AI API (Summarization)

Outbound REST/HTTPS, JSON chat completion for response summarization. Auth: MINIMAX_API_KEY. Rate limit: per-plan limits.

## Component Data-Flow Diagram

```mermaid
flowchart LR
    subgraph "Response Size Limiting Feature"
        RSL["ResponseSizeLimiter<br/>src/services/response-size-limiter.ts"]
        SS["SummarizationService<br/>src/services/summarization-service.ts"]
    end

    TOOL["MCP Tool Handlers<br/>src/server/mcp-tools.ts"] -->|"CallToolResult<br/>(raw JSON)"| RSL
    RSL -->|"estimateTokens(chars/4)"| RSL

    RSL -->|"summarize(jsonContent, targetTokens)"| SS
    RSL -->|"truncateFields(rawResult, targetTokens)"| RSL

    SS -.->|"POST /v1/chat/completions<br/>(JSON request/response)"| MM["MiniMax API<br/>(external, IFR-010)"]

    SS -->|"summarized JSON string"| RSL
    RSL -->|"CallToolResult<br/>(with metadata)"| TOOL

    ENV["MAX_RESPONSE_TOKENS env var"] -.->|"number"| RSL
    ENV2["MINIMAX_API_KEY env var"] -.->|"string"| SS
```

## Interface Contract

| Method | Signature | Preconditions | Postconditions | Raises |
|--------|-----------|---------------|----------------|--------|
| `processResponse` | `processResponse(toolName: string, response: CallToolResult): Promise<CallToolResult>` | `response` is a valid `CallToolResult` from an MCP tool handler; `maxTokens` is initialized from env | If `maxTokens === 0` or estimated tokens <= `maxTokens`, returns `response` unchanged (AC-1, AC-5, AC-7). If estimated tokens > `maxTokens` and AI available, returns summarized response with `{ _summarized: true, originalTokenEstimate, summarizedTokenEstimate, itemsRemoved }` (AC-2, AC-3). If estimated tokens > `maxTokens` and AI unavailable, returns truncated response with `{ _truncated: true, _fallback: "truncation" }` (AC-4). | Never throws — all errors are caught and result in truncation fallback |
| `estimateTokens` | `estimateTokens(text: string): number` | `text` is a non-null string | Returns `Math.ceil(text.length / 4)` — conservative token estimate for mixed CJK/Latin content (FR-013 ubiquitous) | Never raises |
| `needsSummarization` | `needsSummarization(response: CallToolResult): boolean` | `response` is a non-null `CallToolResult`; `maxTokens` > 0 | Returns `true` when `estimateTokens(JSON.stringify(response)) > maxTokens`, `false` otherwise | Never raises |
| `truncateFields` | `truncateFields(response: CallToolResult, targetTokens: number): CallToolResult` | `response` is a non-null `CallToolResult` with serialized size > target limit | Returns a new `CallToolResult` with: text fields truncated (summary <= 100 chars, description <= 50 chars), result array reduced from end to fit target token count, `total` count preserved, metadata `{ _truncated: true, _fallback: "truncation" }` appended (AC-4) | Never raises — always produces a valid result |
| `summarize` | `summarize(jsonContent: string, targetTokens: number): Promise<string>` | `jsonContent` is a non-empty JSON string; `targetTokens` > 0; `apiKey` is configured | Returns a JSON string representing the summarized content with estimated tokens <= `targetTokens` (AC-2, AC-6) | `Error` — if MiniMax API returns error, times out (>10s), or returns unparseable response |
| `callMiniMaxAPI` | `callMiniMaxAPI(messages: MiniMaxMessage[]): Promise<string>` | `messages` is a non-empty array; `apiKey` is set; `apiUrl` is set | Returns the content string from the first choice of the MiniMax chat completion response | `Error` — if HTTP status is not OK, if response has error field, if no choices returned, or if fetch throws |
| `isAvailable` | `isAvailable(): Promise<boolean>` | `apiKey` is initialized | Returns `true` if `apiKey` is non-empty, `false` otherwise. Resolves quickly (no network call) | Never raises — catches all errors, returns `false` |

**Design rationale**:
- **`estimateTokens` uses chars/4**: Conservative for mixed CJK/Latin. CJK chars are 1-2 tokens each, English ~4 chars/token. Dividing by 4 provides a safe upper bound without requiring a full tokenizer.
- **`processResponse` never throws**: The limiter is a safety net layer; it must never break the tool response flow. All errors degrade to truncation.
- **`truncateFields` caps summary at 100, description at 50**: These are the two largest text fields in MCP tool outputs. Preserves URL, title, and numeric fields unchanged.
- **`isAvailable` checks apiKey only (no network call)**: Avoids adding latency to every response. If the API key is set, we attempt the call and handle failures gracefully.
- **`targetTokens` parameter**: Allows the limiter to pass the remaining budget to the summarization prompt, enabling the AI to produce output that fits.
- **Cross-feature contract alignment**: This feature is a Consumer of the MiniMax API (IFR-010, §6.3). It shares the same `MINIMAX_API_KEY` and endpoint pattern (`https://api.minimax.chat/v1/chat/completions`) as the existing `MiniMaxAI` class in `src/crawl/minimax-ai.ts` (Feature #38). The `SummarizationService` uses the same HTTP request/response format but with a different prompt and higher `max_tokens`. No §6.2 Provider/Consumer rows exist for this feature — it operates on MCP tool output, which is internal.

## Visual Rendering Contract (ui: true only)

> N/A — backend-only feature, no visual output (ui: false).

## Internal Sequence Diagram

```mermaid
sequenceDiagram
    participant Handler as MCP Tool Handler
    participant RSL as ResponseSizeLimiter
    participant SS as SummarizationService
    participant MM as MiniMax API

    Note over Handler,MM: Main success path — summarization applied
    Handler->>RSL: processResponse("get_news", rawResult)
    RSL->>RSL: estimateTokens(JSON.stringify(rawResult))
    Note right of RSL: Math.ceil(chars / 4) = 12000
    RSL->>RSL: needsSummarization(rawResult) → true (12000 > 4000)
    RSL->>SS: summarize(jsonContent, 4000)
    SS->>SS: isAvailable() → true
    SS->>MM: POST /v1/chat/completions (system+user prompt)
    MM-->>SS: {choices: [{message: {content: "..."}}]}
    SS->>SS: Validate response is valid JSON
    SS-->>RSL: summarized JSON string
    RSL->>RSL: Parse summarized JSON
    RSL->>RSL: Attach metadata {_summarized: true, originalTokenEstimate: 12000, summarizedTokenEstimate: 3800, itemsRemoved: 30}
    RSL-->>Handler: summarized CallToolResult

    Note over Handler,MM: Error path — MiniMax unavailable
    Handler->>RSL: processResponse("get_trending", largeResult)
    RSL->>RSL: estimateTokens(JSON.stringify(largeResult))
    RSL->>RSL: needsSummarization(largeResult) → true
    RSL->>SS: summarize(jsonContent, 4000)
    SS->>SS: isAvailable() → false (no API key)
    SS-->>RSL: throws Error("MiniMax API key not configured")
    RSL->>RSL: catch error → truncateFields(largeResult, 4000)
    Note right of RSL: Truncate summary to 100 chars,<br/>description to 50 chars,<br/>remove items from end
    RSL->>RSL: Attach metadata {_truncated: true, _fallback: "truncation"}
    RSL-->>Handler: truncated CallToolResult

    Note over Handler,MM: Error path — MiniMax returns error
    Handler->>RSL: processResponse("search_context", hugeResult)
    RSL->>RSL: needsSummarization(hugeResult) → true
    RSL->>SS: summarize(jsonContent, 4000)
    SS->>MM: POST /v1/chat/completions
    MM-->>SS: {error: {message: "rate limit exceeded"}}
    SS-->>RSL: throws Error("MiniMax API error: rate limit exceeded")
    RSL->>RSL: catch error → truncateFields(hugeResult, 4000)
    RSL->>RSL: Attach metadata {_truncated: true, _fallback: "truncation"}
    RSL-->>Handler: truncated CallToolResult

    Note over Handler,RSL: Pass-through path — under limit
    Handler->>RSL: processResponse("ping", smallResult)
    RSL->>RSL: estimateTokens(JSON.stringify(smallResult))
    Note right of RSL: 50 tokens
    RSL->>RSL: needsSummarization(smallResult) → false (50 <= 4000)
    RSL-->>Handler: smallResult (unchanged)
```

## Algorithm / Core Logic

### processResponse

#### Flow Diagram

```mermaid
flowchart TD
    A(["Start: processResponse(toolName, response)"]) --> B{"maxTokens === 0?"}
    B -- YES --> C["Return response unchanged"]
    B -- NO --> D["jsonStr = JSON.stringify(response.content[0].text)"]
    D --> E["tokenEstimate = estimateTokens(jsonStr)"]
    E --> F{"tokenEstimate <= maxTokens?"}
    F -- YES --> G["Return response unchanged"]
    F -- NO --> H["Try: summarizationService.summarize(jsonStr, maxTokens)"]
    H --> I{"Summarization succeeded?"}
    I -- YES --> J["Parse summarized JSON"]
    J --> K["Attach _summarized metadata"]
    K --> L["Return summarized CallToolResult"]
    I -- NO --> M["Catch: truncateFields(response, maxTokens)"]
    M --> N["Attach _truncated metadata"]
    N --> O["Return truncated CallToolResult"]
    C --> P(["End"])
    G --> P
    L --> P
    O --> P
```

#### Pseudocode

```
FUNCTION processResponse(toolName: string, response: CallToolResult) -> Promise<CallToolResult>
  // Step 1: If maxTokens is 0 (unlimited mode), pass through
  IF this.maxTokens === 0 THEN
    RETURN response
  END IF

  // Step 2: Estimate tokens from the serialized text content
  textContent = response.content[0].text
  jsonPayload = JSON.parse(textContent)
  tokenEstimate = estimateTokens(textContent)

  // Step 3: If within limit, pass through
  IF tokenEstimate <= this.maxTokens THEN
    RETURN response
  END IF

  // Step 4: Attempt AI summarization
  TRY
    summarizedJson = await this.summarizationService.summarize(textContent, this.maxTokens)
    summarizedPayload = JSON.parse(summarizedJson)

    // Step 5: Attach metadata
    originalItems = jsonPayload.results?.length ?? jsonPayload.items?.length ?? jsonPayload.runs?.length ?? 0
    summarizedItems = summarizedPayload.results?.length ?? summarizedPayload.items?.length ?? summarizedPayload.runs?.length ?? 0
    summarizedTokenEstimate = estimateTokens(summarizedJson)

    summarizedPayload._summarized = true
    summarizedPayload.originalTokenEstimate = tokenEstimate
    summarizedPayload.summarizedTokenEstimate = summarizedTokenEstimate
    summarizedPayload.itemsRemoved = originalItems - summarizedItems

    RETURN {
      content: [{ type: "text", text: JSON.stringify(summarizedPayload) }]
    }
  CATCH (error)
    // Step 6: Fallback to truncation
    logger.warn({ err: error, toolName }, "AI summarization failed, falling back to truncation")
    RETURN truncateFields(response, this.maxTokens)
  END TRY
END
```

#### Boundary Decisions

| Parameter | Min | Max | Empty/Null | At boundary |
|-----------|-----|-----|------------|-------------|
| `maxTokens` | 0 (unlimited) | None (practical: 100000) | Treated as 0 (unlimited) | 0 = no limiting; 1 = aggressively truncate everything |
| `response.content` | 1 content item | N/A | Empty array: return unchanged (nothing to limit) | Single text content: normal flow |
| `tokenEstimate` | 0 (empty string) | No upper bound | 0 tokens: return unchanged | `tokenEstimate === maxTokens`: return unchanged (<=) |
| `toolName` | Any string | N/A | Empty string: still processes (used for logging only) | N/A |

#### Error Handling

| Condition | Detection | Response | Recovery |
|-----------|-----------|----------|----------|
| MiniMax API key missing | `isAvailable()` returns false | `summarize()` throws Error | `processResponse` catches, falls back to `truncateFields()` |
| MiniMax API HTTP error | Non-200 status code in `callMiniMaxAPI` | Throws Error with status and body | `processResponse` catches, falls back to `truncateFields()` |
| MiniMax API timeout | fetch takes > 10 seconds (AbortController) | Throws Error("MiniMax API timeout") | `processResponse` catches, falls back to `truncateFields()` |
| MiniMax returns malformed JSON | JSON.parse fails on summarized response | Throws SyntaxError | `processResponse` catches, falls back to `truncateFields()` |
| MiniMax returns no choices | `data.choices` is empty/undefined | Throws Error("No choices returned") | `processResponse` catches, falls back to `truncateFields()` |
| Response has no `results`/`items`/`runs` array | Field is undefined in JSON | `truncateFields` treats as single object, truncates text fields only | Returns truncated single-object response |

### estimateTokens

#### Pseudocode

```
FUNCTION estimateTokens(text: string) -> number
  RETURN Math.ceil(text.length / 4)
END
```

> Delegates to simple formula — no separate flow diagram needed. Math.ceil ensures we never undercount.

### truncateFields

#### Flow Diagram

```mermaid
flowchart TD
    A(["Start: truncateFields(response, targetTokens)"]) --> B["Parse JSON from response.content[0].text"]
    B --> C["Identify result array: results, items, or runs"]
    C --> D["Store original count as total (if total field exists, preserve it)"]
    D --> E["Truncate summary fields to 100 chars"]
    E --> F["Truncate description fields to 50 chars"]
    F --> G["Remove items from end of array"]
    G --> H{"estimateTokens(JSON.stringify(result)) <= targetTokens?"}
    H -- NO --> G
    H -- YES --> I["Attach metadata {_truncated: true, _fallback: truncation}"]
    I --> J["Return new CallToolResult"]
    J --> K(["End"])
```

#### Pseudocode

```
FUNCTION truncateFields(response: CallToolResult, targetTokens: number) -> CallToolResult
  // Step 1: Parse the JSON payload
  textContent = response.content[0].text
  payload = JSON.parse(textContent)

  // Step 2: Identify and process the result array
  resultArray = payload.results ?? payload.items ?? payload.runs ?? []
  originalCount = resultArray.length

  // Step 3: Truncate long text fields in each item
  FOR EACH item IN resultArray
    IF item.summary AND item.summary.length > 100 THEN
      item.summary = item.summary.substring(0, 100) + "..."
    END IF
    IF item.description AND item.description.length > 50 THEN
      item.description = item.description.substring(0, 50) + "..."
    END IF
  END FOR

  // Step 4: Remove items from end until within budget
  WHILE resultArray.length > 0 AND estimateTokens(JSON.stringify(payload)) > targetTokens
    resultArray.pop()
  END WHILE

  // Step 5: Attach truncation metadata
  payload._truncated = true
  payload._fallback = "truncation"

  RETURN {
    content: [{ type: "text", text: JSON.stringify(payload) }]
  }
END
```

#### Boundary Decisions

| Parameter | Min | Max | Empty/Null | At boundary |
|-----------|-----|-----|------------|-------------|
| `targetTokens` | 1 | No upper bound | N/A (called internally with valid maxTokens) | 1 = all items removed, only metadata remains |
| `summary` length | 0 | Any | null: skip truncation | Exactly 100 chars: no truncation; 101 chars: truncate to 100+"..." |
| `description` length | 0 | Any | null: skip truncation | Exactly 50 chars: no truncation; 51 chars: truncate to 50+"..." |
| `resultArray` length | 0 | Any | undefined/missing: skip array processing | 0 items: no truncation needed; 1 item: pop removes last |

#### Error Handling

| Condition | Detection | Response | Recovery |
|-----------|-----------|----------|----------|
| JSON parse fails on response text | `JSON.parse` throws SyntaxError | Return original response unchanged (best-effort safety net) | Caller receives unmodified response |
| No recognizable result array | `results`, `items`, `runs` all undefined | Truncate text fields on the top-level object only | Returns truncated single-object response |
| Array reduced to 0 items | `resultArray.length === 0` after truncation loop | Stop removing, return payload with empty array + metadata | Returns minimal response |

### summarize (SummarizationService)

#### Pseudocode

```
FUNCTION summarize(jsonContent: string, targetTokens: number) -> Promise<string>
  // Step 1: Check availability
  IF NOT await this.isAvailable() THEN
    THROW Error("MiniMax API key not configured")
  END IF

  // Step 2: Build summarization prompt
  systemPrompt = "You are a JSON response compressor. Condense the JSON response to fit within " + targetTokens + " estimated tokens (chars/4). Preserve the JSON structure and array format. Reduce verbose fields (summary, description). Remove items from the end if necessary. Return ONLY valid JSON."
  userMessage = jsonContent

  messages = [
    { role: "system", content: systemPrompt },
    { role: "user", content: userMessage }
  ]

  // Step 3: Call MiniMax API with timeout
  controller = new AbortController()
  setTimeout(() => controller.abort(), 10000)  // 10s timeout (NFR-006)

  response = await callMiniMaxAPI(messages, controller.signal)
  RETURN response
END
```

#### Boundary Decisions

| Parameter | Min | Max | Empty/Null | At boundary |
|-----------|-----|-----|------------|-------------|
| `jsonContent` | 1 char | No upper bound | Empty string: throws Error | Single char: still attempts API call |
| `targetTokens` | 1 | No upper bound | 0: not called (processResponse skips) | 1: extremely aggressive summarization |

#### Error Handling

| Condition | Detection | Response | Recovery |
|-----------|-----------|----------|----------|
| API key missing | `apiKey` is empty/undefined | Throws Error("MiniMax API key not configured") | Caller (processResponse) catches, falls back to truncation |
| HTTP error (4xx/5xx) | `response.ok === false` | Throws Error with status and body | Caller catches, falls back to truncation |
| Network error | `fetch` throws TypeError | Re-throws after retries exhausted | Caller catches, falls back to truncation |
| Timeout (>10s) | AbortController aborts fetch | Throws Error("MiniMax API timeout") | Caller catches, falls back to truncation |
| Malformed API response | JSON parse fails or choices missing | Throws Error | Caller catches, falls back to truncation |

### callMiniMaxAPI

#### Pseudocode

```
FUNCTION callMiniMaxAPI(messages: MiniMaxMessage[], signal?: AbortSignal) -> Promise<string>
  // Retry loop (max 3 attempts)
  FOR attempt = 1 TO 3
    TRY
      response = await fetch("https://api.minimax.chat/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": "Bearer " + this.apiKey
        },
        body: JSON.stringify({
          model: "MiniMax-M2.7",
          messages: messages,
          temperature: 0.3,
          max_tokens: 4096
        }),
        signal: signal
      })

      IF NOT response.ok THEN
        text = await response.text()
        THROW Error("MiniMax API " + response.status + ": " + text)
      END IF

      data = await response.json()
      IF data.error THEN THROW Error(data.error.message)
      IF NOT data.choices OR NOT data.choices[0] THEN THROW Error("No choices returned")

      RETURN data.choices[0].message.content
    CATCH (error)
      lastError = error
      IF signal.aborted THEN THROW error  // Don't retry on timeout
      await sleep(500 * attempt)  // Exponential backoff
    END TRY
  END FOR
  THROW lastError
END
```

> Shares the same HTTP pattern as `MiniMaxAI.callAPI()` in `src/crawl/minimax-ai.ts` (Feature #38) but with higher `max_tokens` (4096 vs 512) and abort signal support.

## State Diagram

> N/A — stateless feature. Both `ResponseSizeLimiter` and `SummarizationService` hold no mutable state between calls. Each invocation is independent.

## Test Inventory

| ID | Category | Traces To | Input / Setup | Expected | Kills Which Bug? |
|----|----------|-----------|---------------|----------|-----------------|
| A | FUNC/happy | FR-013 AC-1 | Response with 1000 estimated tokens, maxTokens=4000 | Response returned unchanged, no metadata added | processResponse always modifies even when under limit |
| B | FUNC/happy | FR-013 AC-5 | Response with ~6000 tokens (24000 chars), maxTokens=8000 | Response returned unchanged | maxTokens config not respected, hardcoded to 4000 |
| C | FUNC/happy | FR-013 AC-7 | maxTokens=0, response with any size | Response returned unchanged (unlimited mode) | maxTokens=0 treated as error instead of unlimited |
| D | FUNC/happy | FR-013 AC-2 | Response with ~12000 tokens, maxTokens=4000, AI available | Summarized response returned with `_summarized: true` metadata | Summarization not invoked when over limit |
| E | FUNC/happy | FR-013 AC-3 | Summarized response from test D | Metadata includes `_summarized: true, originalTokenEstimate: ~12000, summarizedTokenEstimate <= 4000, itemsRemoved >= 0` | Metadata fields missing or wrong type |
| F | FUNC/error | FR-013 AC-4, §3 Raises | Response over limit, MiniMax API key not configured | Response truncated with `_truncated: true, _fallback: "truncation"` metadata | Truncation fallback not triggered on AI failure |
| G | FUNC/error | §3 processResponse error handling | Response over limit, MiniMax API returns HTTP 500 | Response truncated with truncation metadata, no exception thrown | HTTP error propagated instead of fallback |
| H | FUNC/error | §3 processResponse error handling | Response over limit, MiniMax API times out (>10s) | Response truncated with truncation metadata | Timeout error propagated instead of fallback |
| I | FUNC/error | §3 summarize error handling | Response over limit, MiniMax returns malformed JSON | Response truncated with truncation metadata | JSON parse error propagated instead of fallback |
| J | BNDRY/edge | §5c processResponse boundary table | Response with tokenEstimate exactly equal to maxTokens (e.g., 4000) | Response returned unchanged (<= check) | Off-by-one: < instead of <= |
| K | BNDRY/edge | §5c processResponse boundary table | maxTokens=1, response with 2 tokens | Truncation applied, result minimal | Cannot handle very small maxTokens |
| L | BNDRY/edge | §5c truncateFields boundary table | Response with summary exactly 100 chars | Summary not truncated (no "..." appended) | Truncation at boundary adds unnecessary "..." |
| M | BNDRY/edge | §5c truncateFields boundary table | Response with description exactly 50 chars | Description not truncated | Off-by-one in description truncation |
| N | BNDRY/edge | §5c truncateFields boundary table | Response with empty result array `[]`, over token limit | Payload returned with metadata, empty array preserved | Empty array causes error or infinite loop |
| O | BNDRY/edge | §5c truncateFields boundary table | Response with no `results`/`items`/`runs` field | Text fields truncated on top-level object, metadata added | Missing array field causes crash |
| P | FUNC/happy | FR-013 AC-6 | search_context-style response with 50 results (~12000 tokens), maxTokens=4000, AI available | Summarized response fits within ~4000 estimated tokens | AI summarization not effective for large datasets |
| Q | FUNC/happy | §3 estimateTokens | Empty string input | Returns 0 | Math.ceil of 0/4 returns NaN or 1 |
| R | BNDRY/edge | §5c summarize boundary table | jsonContent with 1 character | Summarization attempted (not skipped) | Empty/short content skipped incorrectly |
| S | FUNC/error | §3 callMiniMaxAPI error handling | MiniMax API returns `{error: {message: "rate limited"}}` | Error thrown with message "rate limited", falls back to truncation | API error field not checked |
| T | FUNC/happy | §3 truncateFields | Response with 20 items, each having 200-char summary, maxTokens=4000 | Items truncated from end, summaries capped at 100 chars, `total` preserved | Items removed from beginning, total overwritten |
| U | BNDRY/edge | §5c truncateFields boundary table | Response with summary=null, description=null | Null fields left unchanged (no crash) | Null string truncation causes TypeError |
| V | FUNC/happy | §3 processResponse | Response with 0 tokens (empty text content) | Returned unchanged | Empty response triggers summarization |
| W | INTG/api | §3 SummarizationService, IFR-010 | Real MiniMax API call with test key and sample JSON | Returns valid summarized JSON string | API endpoint wrong, auth header missing, response schema mismatch |
| X | INTG/api | §3 processResponse + SummarizationService | Real MiniMax API unavailable (network error), response over limit | Falls back to truncation gracefully | Network error not caught, exception propagated to caller |
| Y | FUNC/happy | §5c truncateFields | Response where truncated items still exceed targetTokens even at 0 items | Returns minimal payload with metadata (best-effort) | Infinite loop when truncation cannot reach target |
| Z | FUNC/happy | §3 callMiniMaxAPI | First 2 attempts fail, 3rd succeeds | Returns result from 3rd attempt (retry logic works) | Retries not attempted or skipped |

**Negative test count**: FUNC/error = 4 (F, G, H, I), BNDRY/edge = 7 (J, K, L, M, N, O, U), INTG/api error = 1 (X), BNDRY/error-adjacent = 1 (S) = 13 negative/boundary rows out of 26 total = **50%** negative ratio.

## Tasks

### Task 1: Write failing tests
**Files**: `src/services/__tests__/response-size-limiter.test.ts`, `src/services/__tests__/summarization-service.test.ts`
**Steps**:
1. Create test files with imports for vitest, Mock helpers, and CallToolResult type
2. Write test code for each row in Test Inventory:
   - Tests A-C: Pass-through scenarios (under limit, custom limit, unlimited mode)
   - Tests D-E: AI summarization success path
   - Tests F-I: Error/fallback scenarios (no key, HTTP error, timeout, malformed response)
   - Tests J-O: Boundary conditions (exact match, min tokens, field lengths, empty array, missing fields)
   - Test P: Large dataset summarization
   - Tests Q-R: estimateTokens and summarize edge cases
   - Tests S-Z: API error handling, truncation logic, retry, integration
3. Mock `SummarizationService` for `ResponseSizeLimiter` unit tests; mock `fetch` for `SummarizationService` unit tests
4. Run: `npx vitest run src/services/__tests__/response-size-limiter.test.ts src/services/__tests__/summarization-service.test.ts`
5. **Expected**: All tests FAIL for the right reason (classes don't exist yet)

### Task 2: Implement minimal code
**Files**: `src/services/response-size-limiter.ts`, `src/services/summarization-service.ts`
**Steps**:
1. Create `SummarizationService` class per §5 Algorithm pseudocode:
   - `isAvailable()` — check apiKey is non-empty
   - `callMiniMaxAPI()` — HTTP POST to MiniMax with retry + AbortController
   - `summarize()` — build prompt, call API, return result
2. Create `ResponseSizeLimiter` class per §5 Algorithm pseudocode:
   - Constructor reads `MAX_RESPONSE_TOKENS` env var, creates `SummarizationService`
   - `estimateTokens()` — `Math.ceil(text.length / 4)`
   - `truncateFields()` — cap text fields, remove items from end, attach metadata
   - `processResponse()` — main entry: check limit, try summarize, fallback truncate
3. Run: `npx vitest run src/services/__tests__/response-size-limiter.test.ts src/services/__tests__/summarization-service.test.ts`
4. **Expected**: All tests PASS

### Task 3: Coverage Gate
1. Run: `npx vitest run --coverage src/services/__tests__/response-size-limiter.test.ts src/services/__tests__/summarization-service.test.ts`
2. Check thresholds: line >= 90%, branch >= 80%. If below: return to Task 1.
3. Record coverage output as evidence.

### Task 4: Refactor
1. Extract shared MiniMax API call pattern into a common utility if both `MiniMaxAI` and `SummarizationService` have duplicated HTTP logic
2. Ensure consistent error type naming and message format
3. Add JSDoc documentation to all public methods
4. Run full test suite. All tests PASS.

### Task 5: Mutation Gate
1. Run: `npx stryker run --mutate="src/services/response-size-limiter.ts,src/services/summarization-service.ts"`
2. Check threshold: mutation score >= 80%. If below: improve assertions.
3. Record mutation output as evidence.

## Verification Checklist
- [x] All SRS acceptance criteria (from srs_trace: FR-013 AC-1 through AC-7) traced to Interface Contract postconditions
- [x] All SRS acceptance criteria traced to Test Inventory rows (AC-1→A, AC-2→D, AC-3→E, AC-4→F, AC-5→B, AC-6→P, AC-7→C)
- [x] Algorithm pseudocode covers all non-trivial methods (processResponse, truncateFields, summarize, callMiniMaxAPI)
- [x] Boundary table covers all algorithm parameters
- [x] Error handling table covers all Raises entries (6 error conditions for summarize/callMiniMaxAPI + 3 for truncateFields)
- [x] Test Inventory negative ratio >= 40% (50% = 13/26)
- [x] Visual Rendering Contract: N/A — ui: false
- [x] Visual Rendering Contract element coverage: N/A — ui: false
- [x] Every skipped section has explicit "N/A — [reason]"
- [x] All functions/methods named in §4.7 have at least one Test Inventory row (processResponse→A,D,F,G,J,K; estimateTokens→Q; needsSummarization→J; truncateFields→F,L,M,N,O,T,U,Y; summarize→D,P,R; callMiniMaxAPI→S,W,Z; isAvailable→F)

## Clarification Addendum

> No clarifications required — all specifications were unambiguous.

| # | Category | Original Ambiguity | Resolution | Authority |
|---|----------|--------------------|------------|-----------|
| — | — | — | — | assumed |
