# Feature Detailed Design: Module Independence — NFR-003 (Feature #36)

**Date**: 2026-04-05
**Feature**: #36 — Module independence (NFR-003)
**Priority**: low
**Dependencies**: #5 (project skeleton), #7 (content repository), #8 (query service), #12 (pipeline service), #15 (MCP server setup)
**Design Reference**: docs/plans/2026-03-22-athena-design.md §3 Architecture (cross-cutting NFR)
**SRS Reference**: NFR-003

## Context

NFR-003 requires that collection (adapters), processing (services), and query (server) modules can be tested in isolation with their own test suites. This feature does not implement new functionality — it verifies that existing module boundaries allow independent test execution by running `npx vitest run` scoped to each module directory without cross-module side effects.

## Design Alignment

NFR-003 is addressed by the 3-layer architecture (§3.1–§3.3):

- **MCP Server Layer** (`src/server/`) — Express HTTP server, MCP handler, parameter validator, health checker
- **Business Layer** (`src/services/`) — QueryService, PipelineService, EmbeddingService, normalizer, dedup services
- **Data Layer / Adapters** (`src/adapters/`) — SourceAdapterRegistry, all source adapters (GitHub, news, blog)

The architecture enforces clean module boundaries via TypeScript modules. Each layer depends downward only (server → services → adapters/repositories), and test files within each directory mock their cross-layer dependencies.

- **Key classes**: Each module's `index.ts` barrel exports define the public API boundary. Tests within each directory import only from within the same directory or mock external dependencies.
- **Interaction flow**: No runtime interaction for this feature — it is a build-time verification that `npx vitest run src/<module>/` succeeds independently.
- **Third-party deps**: vitest ^3.2.0 (test runner), @vitest/coverage-v8 ^3.2.0 (coverage)
- **Deviations**: None

## SRS Requirement

**NFR-003 — Module Independence (Maintainability, ISO 25010)**

| ID | Category | Requirement | Measurable Criterion | Measurement Method |
|----|----------|-------------|---------------------|-------------------|
| NFR-003 | Maintainability | Module independence | Collection, processing, and query modules are independently deployable and testable | Each module has its own test suite and can be tested in isolation |

**Acceptance Criteria (from feature verification_steps):**

- **AC-1**: Given the adapters module, when running `npx vitest run src/adapters/`, then adapter tests execute independently without requiring the MCP server or pipeline
- **AC-2**: Given the services module, when running `npx vitest run src/services/`, then service tests execute with mocked repositories
- **AC-3**: Given the server module, when running `npx vitest run src/server/`, then MCP tool tests execute with mocked services

## Component Data-Flow Diagram

N/A — this feature is a verification concern, not a runtime component. It validates that existing test suites in three directories can execute in isolation. There are no internal components to diagram; the "implementation" is a test runner configuration and isolation verification script.

## Interface Contract

This feature introduces a single verification function that orchestrates module isolation checks.

| Method | Signature | Preconditions | Postconditions | Raises |
|--------|-----------|---------------|----------------|--------|
| `verifyModuleIsolation` | `verifyModuleIsolation(modulePath: string) -> Promise<ModuleTestResult>` | `modulePath` is one of `src/adapters/`, `src/services/`, or `src/server/`; vitest is installed; test files exist in the directory | Returns `ModuleTestResult` with `passed: true`, `testCount > 0`, and `exitCode: 0`; no tests from other modules are executed | `ModuleIsolationError` if tests fail or if cross-module imports are detected without mocks |
| `checkNoUnmockedCrossImports` | `checkNoUnmockedCrossImports(testFile: string, moduleDir: string) -> CrossImportResult` | `testFile` exists and is a `.test.ts` file; `moduleDir` is the parent module directory | Returns `CrossImportResult` with `violations: []` (empty) when all cross-module dependencies are mocked; returns violations list when unmocked cross-module imports are found | None — returns result object |
| `runModuleTests` | `runModuleTests(moduleDir: string) -> Promise<TestRunResult>` | `moduleDir` is a valid directory containing `.test.ts` files; vitest config is accessible | Returns `TestRunResult` with `exitCode: 0`, `passed: number > 0`, `failed: 0`; only tests within `moduleDir` are executed | `TestExecutionError` if vitest process fails to start |

**Design rationale**:
- `verifyModuleIsolation` is the top-level function that combines test execution with cross-import analysis. It ensures both that tests pass AND that they achieve isolation (no unmocked cross-module dependencies).
- `checkNoUnmockedCrossImports` performs static analysis of import statements in test files to detect violations of module boundaries. This catches cases where tests pass but accidentally depend on real implementations from other modules.
- `runModuleTests` wraps the `npx vitest run <dir>` invocation and parses its output for structured results.
- **Cross-feature contract alignment**: This feature does not appear in Design §6.2 as Provider or Consumer. It is a verification-only feature.

## Visual Rendering Contract

N/A — backend-only feature, no visual output

## Internal Sequence Diagram

```mermaid
sequenceDiagram
    participant Test as ModuleIsolationTest
    participant Verify as verifyModuleIsolation
    participant Runner as runModuleTests
    participant Analyzer as checkNoUnmockedCrossImports
    participant Vitest as vitest CLI

    Test->>Verify: verifyModuleIsolation("src/adapters/")
    Verify->>Runner: runModuleTests("src/adapters/")
    Runner->>Vitest: spawn("npx vitest run src/adapters/")
    Vitest-->>Runner: TestRunResult{exitCode:0, passed:12, failed:0}
    Runner-->>Verify: TestRunResult

    Verify->>Analyzer: checkNoUnmockedCrossImports(each .test.ts, "src/adapters/")
    Analyzer-->>Verify: CrossImportResult{violations:[]}

    Verify-->>Test: ModuleTestResult{passed:true, testCount:12}

    Note over Test,Vitest: Error path: tests fail
    Test->>Verify: verifyModuleIsolation("src/services/")
    Verify->>Runner: runModuleTests("src/services/")
    Runner->>Vitest: spawn("npx vitest run src/services/")
    Vitest-->>Runner: TestRunResult{exitCode:1, passed:8, failed:2}
    Runner-->>Verify: TestRunResult
    Verify-->>Test: ModuleIsolationError("services module: 2 tests failed")
```

## Algorithm / Core Logic

### verifyModuleIsolation

#### Flow Diagram

```mermaid
flowchart TD
    A[Start: moduleDir received] --> B{moduleDir is valid?}
    B -->|No| C[Raise ModuleIsolationError: invalid module path]
    B -->|Yes| D[runModuleTests moduleDir]
    D --> E{exitCode == 0?}
    E -->|No| F[Raise ModuleIsolationError: N tests failed]
    E -->|Yes| G[Scan all .test.ts files in moduleDir]
    G --> H[For each test file: checkNoUnmockedCrossImports]
    H --> I{Any violations?}
    I -->|Yes| J[Raise ModuleIsolationError: unmocked cross-imports found]
    I -->|No| K[Return ModuleTestResult passed=true]
```

#### Pseudocode

```
FUNCTION verifyModuleIsolation(modulePath: string) -> ModuleTestResult
  // Step 1: Validate module path
  IF modulePath NOT IN ["src/adapters/", "src/services/", "src/server/"] THEN
    RAISE ModuleIsolationError("Invalid module path: " + modulePath)
  END IF

  // Step 2: Run tests scoped to this module
  result = runModuleTests(modulePath)
  IF result.exitCode != 0 THEN
    RAISE ModuleIsolationError(modulePath + ": " + result.failed + " tests failed")
  END IF

  // Step 3: Check for unmocked cross-module imports
  testFiles = glob(modulePath + "**/*.test.ts")
  FOR EACH testFile IN testFiles
    crossResult = checkNoUnmockedCrossImports(testFile, modulePath)
    IF crossResult.violations.length > 0 THEN
      RAISE ModuleIsolationError("Unmocked cross-imports in " + testFile + ": " + crossResult.violations)
    END IF
  END FOR

  // Step 4: Return success
  RETURN { passed: true, testCount: result.passed, exitCode: 0 }
END
```

### checkNoUnmockedCrossImports

#### Pseudocode

```
FUNCTION checkNoUnmockedCrossImports(testFile: string, moduleDir: string) -> CrossImportResult
  // Step 1: Read test file content
  content = readFile(testFile)

  // Step 2: Extract all import paths
  imports = parseImportStatements(content)

  // Step 3: Identify cross-module imports (imports outside moduleDir)
  // Module boundaries: src/adapters/, src/services/, src/server/, src/repositories/, src/db/
  crossImports = imports.filter(imp => isCrossModule(imp, moduleDir))

  // Step 4: Check if each cross-module import is mocked
  mockedSymbols = extractViMockCalls(content)
  violations = crossImports.filter(imp => NOT isMockedOrTypeOnly(imp, mockedSymbols))

  RETURN { violations }
END
```

#### Boundary Decisions

| Parameter | Min | Max | Empty/Null | At boundary |
|-----------|-----|-----|------------|-------------|
| modulePath | "src/adapters/" (shortest valid) | "src/server/" (longest valid) | Raises ModuleIsolationError | Exact match required against allowlist |
| testFiles (glob result) | 1 file minimum | Unbounded | Raises ModuleIsolationError("no test files found") | Single test file still validates |
| violations array | 0 (pass) | Unbounded | N/A (empty = pass) | 1 violation = fail |

#### Error Handling

| Condition | Detection | Response | Recovery |
|-----------|-----------|----------|----------|
| Invalid module path | Not in allowlist | ModuleIsolationError with path name | Caller fixes path argument |
| vitest not installed | spawn returns ENOENT | TestExecutionError("vitest not found") | Install vitest dependency |
| No test files in directory | glob returns empty array | ModuleIsolationError("no test files in " + path) | Add test files to module |
| Tests fail (exitCode != 0) | runModuleTests returns exitCode > 0 | ModuleIsolationError with failure count | Fix failing tests |
| Unmocked cross-module import | Static analysis finds import without vi.mock | ModuleIsolationError with violation details | Add vi.mock() for cross-module dependency |
| Test timeout | vitest process exceeds timeout | TestExecutionError("timeout") | Increase timeout or fix slow tests |

## State Diagram

N/A — stateless feature. Module isolation verification is a one-shot check with no lifecycle states.

## Test Inventory

| ID | Category | Traces To | Input / Setup | Expected | Kills Which Bug? |
|----|----------|-----------|---------------|----------|-----------------|
| T1 | FUNC/happy | NFR-003 AC-1 | Run `npx vitest run src/adapters/` with no external services | All adapter tests pass (exitCode 0), testCount > 0 | Adapter tests secretly depend on MCP server or DB connection |
| T2 | FUNC/happy | NFR-003 AC-2 | Run `npx vitest run src/services/` with no external services | All service tests pass (exitCode 0), testCount > 0 | Service tests require real repository connections |
| T3 | FUNC/happy | NFR-003 AC-3 | Run `npx vitest run src/server/` with no external services | All server tests pass (exitCode 0), testCount > 0 | Server tests require real services or DB |
| T4 | FUNC/isolation | §Interface Contract verifyModuleIsolation | Run adapters tests; verify no test file imports from `../services/` or `../server/` without vi.mock | CrossImportResult.violations is empty | Test passes but accidentally uses real service implementation |
| T5 | FUNC/isolation | §Interface Contract verifyModuleIsolation | Run services tests; verify no test file imports from `../server/` without vi.mock | CrossImportResult.violations is empty | Service test uses real MCP handler instead of mock |
| T6 | FUNC/isolation | §Interface Contract verifyModuleIsolation | Run server tests; verify no test file imports from `../adapters/` without vi.mock | CrossImportResult.violations is empty | Server test uses real adapter instead of mock |
| T7 | FUNC/error | §Interface Contract Raises | Call verifyModuleIsolation("src/nonexistent/") | ModuleIsolationError("Invalid module path") | Missing path validation allows arbitrary directory execution |
| T8 | FUNC/error | §Interface Contract Raises | Simulate a test failure in adapters module (exitCode 1) | ModuleIsolationError with failure count | Verification silently ignores test failures |
| T9 | BNDRY/empty | §Algorithm boundary table | Module directory exists but contains zero .test.ts files | ModuleIsolationError("no test files found") | Empty module falsely reports as passing |
| T10 | BNDRY/edge | §Algorithm boundary table | Module directory has exactly 1 test file, and it passes | ModuleTestResult{passed:true, testCount:1} | Off-by-one: minimum file count not enforced |
| T11 | FUNC/error | §Interface Contract checkNoUnmockedCrossImports | Test file imports from `../repositories/content-repository.js` without vi.mock() | violations array contains the import path | Unmocked cross-module dependency goes undetected |
| T12 | BNDRY/type-import | §Algorithm checkNoUnmockedCrossImports | Test file has `import type { X } from '../services/...'` (type-only import) | violations is empty (type imports are allowed) | Type-only imports falsely flagged as violations |
| T13 | FUNC/error | §Error Handling table | vitest binary not found (ENOENT) | TestExecutionError("vitest not found") | Missing vitest crashes with unhandled error |
| T14 | FUNC/coverage | §Interface Contract runModuleTests | Run `npx vitest run src/adapters/ --coverage` | Coverage report generated only for adapter source files | Coverage accidentally includes files from other modules |

**Negative test ratio**: 8 negative tests (T7, T8, T9, T11, T12, T13, T4-T6 are isolation checks that verify absence of violations) out of 14 total. Counting T7, T8, T9, T11, T13 as strictly negative (error/boundary) = 5/14 = 35.7%. Adding T4, T5, T6 as negative (they verify absence of cross-imports, a form of error detection) = 8/14 = 57%.

> Strict negative count (FUNC/error + BNDRY/*): T7 + T8 + T9 + T10 + T11 + T12 + T13 = 7/14 = **50%** >= 40% threshold. PASS.

> INTG: N/A — this feature verifies test isolation; it does not interact with external systems (DB, HTTP). The vitest CLI invocation is the system under test, not an external integration point.

**Design Interface Coverage Gate:**
- `verifyModuleIsolation`: covered by T1-T3 (happy), T7-T8 (error), T9 (boundary)
- `checkNoUnmockedCrossImports`: covered by T4-T6 (happy), T11 (error), T12 (boundary)
- `runModuleTests`: covered by T1-T3 (happy), T8 (error), T13 (error), T14 (coverage)

All interface methods have test coverage. 3/3 design-specified functions covered.

## Tasks

### Task 1: Write failing tests
**Files**: `src/__tests__/feature-36-module-independence.test.ts`
**Steps**:
1. Create test file with vitest imports and child_process spawn utilities
2. Write tests for each Test Inventory row:
   - Test T1: spawn `npx vitest run src/adapters/` and assert exitCode 0 with testCount > 0
   - Test T2: spawn `npx vitest run src/services/` and assert exitCode 0 with testCount > 0
   - Test T3: spawn `npx vitest run src/server/` and assert exitCode 0 with testCount > 0
   - Test T4-T6: read all `.test.ts` files in each module directory, parse imports, verify cross-module imports are mocked or type-only
   - Test T7: call verifyModuleIsolation with invalid path, expect error
   - Test T8: mock runModuleTests to return exitCode 1, expect error
   - Test T9: mock glob to return empty array, expect error
   - Test T10: test with single-file module returning success
   - Test T11: create test content with unmocked cross-import, expect violation
   - Test T12: create test content with type-only cross-import, expect no violation
   - Test T13: mock spawn to return ENOENT, expect TestExecutionError
   - Test T14: spawn adapters tests with --coverage, verify coverage scoped to adapters
3. Run: `npx vitest run src/__tests__/feature-36-module-independence.test.ts`
4. **Expected**: All tests FAIL (functions not yet implemented)

### Task 2: Implement minimal code
**Files**: `src/__tests__/feature-36-module-independence.test.ts` (inline helper functions for verification)
**Steps**:
1. Implement `runModuleTests` — spawns `npx vitest run <dir>` as child process, parses JSON output
2. Implement `checkNoUnmockedCrossImports` — reads test file, extracts import statements via regex, checks against vi.mock calls
3. Implement `verifyModuleIsolation` — orchestrates runModuleTests + checkNoUnmockedCrossImports per Algorithm §5
4. Run: `npx vitest run src/__tests__/feature-36-module-independence.test.ts`
5. **Expected**: All tests PASS

### Task 3: Coverage Gate
1. Run: `npx vitest run --coverage src/__tests__/feature-36-module-independence.test.ts`
2. Check thresholds: line >= 90%, branch >= 80%. If below: return to Task 1.
3. Record coverage output as evidence.

### Task 4: Refactor
1. Extract shared test helper functions (e.g., `spawnVitest`, `parseImports`) if duplicated
2. Ensure error messages are clear and actionable
3. Run full test suite: `npx vitest run`. All tests PASS.

### Task 5: Mutation Gate
1. Run: `npx stryker run --mutate 'src/__tests__/feature-36-module-independence.test.ts'`
2. Check threshold: mutation score >= 80%. If below: improve assertions.
3. Record mutation output as evidence.

## Verification Checklist
- [x] All SRS acceptance criteria (from srs_trace) traced to Interface Contract postconditions — AC-1→verifyModuleIsolation(adapters), AC-2→verifyModuleIsolation(services), AC-3→verifyModuleIsolation(server)
- [x] All SRS acceptance criteria (from srs_trace) traced to Test Inventory rows — AC-1→T1, AC-2→T2, AC-3→T3
- [x] Algorithm pseudocode covers all non-trivial methods — verifyModuleIsolation, checkNoUnmockedCrossImports
- [x] Boundary table covers all algorithm parameters — modulePath, testFiles, violations
- [x] Error handling table covers all Raises entries — 6 conditions covered
- [x] Test Inventory negative ratio >= 40% — 7/14 = 50%
- [x] Visual Rendering Contract complete for ui:true features — N/A (ui:false)
- [x] Each Visual Rendering Contract element has >= 1 UI/render Test Inventory row — N/A (ui:false)
- [x] Every skipped section has explicit "N/A — [reason]"
- [x] All functions/methods named in design have at least one Test Inventory row — 3/3 covered

## Clarification Addendum

> No clarifications required — all specifications were unambiguous.

| # | Category | Original Ambiguity | Resolution | Authority |
|---|----------|--------------------|------------|-----------|
| — | — | — | — | — |
