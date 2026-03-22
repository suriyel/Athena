# Feature Detailed Design: Semantic Deduplication (Feature #11)

**Date**: 2026-03-22
**Feature**: #11 — Semantic deduplication (FR-007)
**Priority**: high
**Dependencies**: Feature #5 (ContentRepository — passing), Feature #7 (EmbeddingService — passing)
**Design Reference**: docs/plans/2026-03-22-athena-design.md § 4.2
**SRS Reference**: FR-007

## Context

After embedding generation, check cosine similarity of new content against existing embeddings. If similarity exceeds a configurable threshold (default 0.85 from config.dedupThreshold), discard the new item as a semantic duplicate. This prevents storing articles with near-identical content from different sources.

## Design Alignment

From §4.2 (Data Collection Pipeline):

- **Key classes**: `PipelineService` has private method `checkSemanticDuplicate(embedding: number[]): Promise<boolean>` delegating to `ContentRepository.semanticSearch`.
- **Interaction flow**: Semantic dedup happens AFTER embedding generation in the pipeline flow. If similarity > threshold → discard item, log.
- **Third-party deps**: None beyond existing ContentRepository, EmbeddingService, and config module.
- **Deviations**: Feature #11 implements `SemanticDeduplicationService` as a standalone service (same pattern as Feature #10). Threshold read from config at construction time.

## SRS Requirement

### FR-007: Content-Level Semantic Deduplication

**Priority**: Must
**EARS**: If two content items have embedding cosine similarity above a configurable threshold (default 0.85), the system shall deduplicate by keeping only the earlier entry.
**Acceptance Criteria**:
- Given content A (stored) and content B (new) have cosine similarity 0.92 (above threshold 0.85), when content B is processed, then the system discards content B and logs "semantic duplicate detected"
- Given content A and content C have cosine similarity 0.70 (below threshold), when content C is processed, then the system stores content C as a new entry
- Given the threshold is configured to 0.90 via configuration file, when content with similarity 0.87 is processed, then the system stores it (below configured threshold)

## Component Data-Flow Diagram

N/A — single-class feature with one public method that delegates to ContentRepository.semanticSearch. See Interface Contract below.

## Interface Contract

| Method | Signature | Preconditions | Postconditions | Raises |
|--------|-----------|---------------|----------------|--------|
| `checkSemantic` | `checkSemantic(embedding: number[]): Promise<SemanticCheckResult>` | `embedding` is a non-empty number array; threshold is set | Returns `{ isDuplicate: true, similarity, matchUrl }` if top match similarity > threshold; returns `{ isDuplicate: false }` otherwise. Logs "semantic duplicate detected" with { similarity, matchUrl, threshold } when duplicate found. | DB errors propagate to caller |

**Design rationale**:
- Single method: the service only checks — storage decision is made by the caller (PipelineService)
- Threshold passed via constructor from config for testability
- Returns similarity score and match URL for diagnostic logging by the pipeline

## Internal Sequence Diagram

N/A — single-class implementation with one method. Calls ContentRepository.semanticSearch(embedding, 1, 0) to get the top-1 most similar item, compares similarity to threshold.

## Algorithm / Core Logic

### checkSemantic

#### Flow Diagram

```mermaid
flowchart TD
    A["checkSemantic(embedding)"] --> B{embedding is empty array?}
    B -->|Yes| C["Return { isDuplicate: false }"]
    B -->|No| D["matches = contentRepo.semanticSearch(embedding, 1, 0)"]
    D --> E{matches.length === 0?}
    E -->|Yes| F["Return { isDuplicate: false }"]
    E -->|No| G{matches[0].similarity > threshold?}
    G -->|Yes| H["Log: 'semantic duplicate detected' with { similarity, matchUrl, threshold }"]
    H --> I["Return { isDuplicate: true, similarity, matchUrl }"]
    G -->|No| J["Return { isDuplicate: false }"]
```

#### Pseudocode

```
FUNCTION checkSemantic(embedding: number[]) -> SemanticCheckResult
  // Step 1: Guard against empty embedding
  IF embedding.length === 0 THEN RETURN { isDuplicate: false }

  // Step 2: Find top-1 most similar content
  matches = await contentRepo.semanticSearch(embedding, 1, 0)

  // Step 3: Check if any match exceeds threshold
  IF matches.length === 0 THEN RETURN { isDuplicate: false }

  topMatch = matches[0]
  IF topMatch.similarity > threshold THEN
    logger.info({ similarity: topMatch.similarity, matchUrl: topMatch.url, threshold }, 'semantic duplicate detected')
    RETURN { isDuplicate: true, similarity: topMatch.similarity, matchUrl: topMatch.url }
  END

  RETURN { isDuplicate: false }
END
```

#### Boundary Decisions

| Parameter | Min | Max | Empty/Null | At boundary |
|-----------|-----|-----|------------|-------------|
| `embedding` | 1-element array | No limit | Empty array → isDuplicate: false | Single element → valid search |
| `threshold` | 0.0 | 1.0 | N/A (always set from config) | At 0.0 → everything is duplicate; at 1.0 → nothing is duplicate |
| `similarity` at threshold | exactly equal | above | N/A | similarity === threshold → NOT duplicate (strict >) |

#### Error Handling

| Condition | Detection | Response | Recovery |
|-----------|-----------|----------|----------|
| DB error during semanticSearch | Exception from Drizzle | Error propagates to caller | Pipeline logs error, marks source as failed |
| No embeddings in DB | semanticSearch returns [] | Return isDuplicate: false | Normal flow — first item always stored |

## State Diagram

N/A — stateless feature. Each call is independent.

## Test Inventory

| ID | Category | Traces To | Input / Setup | Expected | Kills Which Bug? |
|----|----------|-----------|---------------|----------|-----------------|
| A | happy path | VS-1, FR-007 AC-1 | embedding with top match similarity 0.92, threshold 0.85 | `{ isDuplicate: true, similarity: 0.92, matchUrl }` | Missing similarity check |
| B | happy path | VS-1, FR-007 AC-1 | Same as A | Logger called with "semantic duplicate detected" and { similarity, matchUrl, threshold } | Missing log |
| C | happy path | VS-2, FR-007 AC-2 | embedding with top match similarity 0.70, threshold 0.85 | `{ isDuplicate: false }` | Always returning true |
| D | happy path | VS-3, FR-007 AC-3 | embedding with similarity 0.87, threshold 0.90 | `{ isDuplicate: false }` — 0.87 < 0.90 | Hardcoded threshold |
| E | boundary | §Algorithm boundary | Empty embedding array | `{ isDuplicate: false }`, no DB call | Crash on empty array |
| F | boundary | §Algorithm boundary | No embeddings in DB (semanticSearch returns []) | `{ isDuplicate: false }` | Index-out-of-bounds on empty result |
| G | boundary | §Algorithm boundary | similarity === threshold (0.85 exactly) | `{ isDuplicate: false }` — strict > not >= | Off-by-one: >= vs > |
| H | error | §Error handling row 1 | semanticSearch throws DB error | Error propagates to caller | Swallowed exception |
| I | boundary | §Algorithm boundary | threshold = 0.0 | Everything is duplicate (similarity always > 0 for non-trivial content) | Missing threshold config |
| J | boundary | §Algorithm boundary | threshold = 1.0 | Nothing is duplicate (similarity never > 1.0) | Inverted comparison |

Negative tests (E, F, G, H, I, J) = 6 out of 10 = 60% ≥ 40% ✓

## Tasks

### Task 1: Write failing tests
**Files**: `src/services/semantic-dedup-service.test.ts`
**Steps**:
1. Create test file, mock ContentRepository.semanticSearch and logger
2. Write tests A-J from Test Inventory
3. Run: `npx vitest run src/services/semantic-dedup-service.test.ts`
4. **Expected**: All tests FAIL (module not found)

### Task 2: Implement minimal code
**Files**: `src/services/semantic-dedup-service.ts`, `src/services/index.ts`
**Steps**:
1. Create `SemanticDeduplicationService` class with constructor(contentRepo, threshold, logger)
2. Implement `checkSemantic(embedding)` per Algorithm pseudocode
3. Export types: `SemanticCheckResult`
4. Re-export from `src/services/index.ts`
5. Run: `npx vitest run src/services/semantic-dedup-service.test.ts`
6. **Expected**: All tests PASS

### Task 3: Coverage Gate
1. Run: `npx vitest run --coverage`
2. Check line ≥ 90%, branch ≥ 80%.

### Task 4: Refactor
1. Review for naming consistency
2. Run full test suite: `npx vitest run`

### Task 5: Mutation Gate
1. Run: `npx stryker run --mutate='src/services/semantic-dedup-service.ts'`
2. Check mutation score ≥ 80%.

### Task 6: Create example
1. Create `examples/11-semantic-deduplication.ts`
2. Update `examples/README.md`

## Verification Checklist
- [x] All verification_steps traced to Interface Contract postconditions
- [x] All verification_steps traced to Test Inventory rows (VS-1→A,B; VS-2→C; VS-3→D)
- [x] Algorithm pseudocode covers all non-trivial methods
- [x] Boundary table covers all algorithm parameters
- [x] Error handling table covers all Raises entries
- [x] Test Inventory negative ratio >= 40% (60%)
- [x] Every skipped section has explicit "N/A — [reason]"
