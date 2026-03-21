# Athena — Worker Session Guide

## Orient

1. Read `task-progress.md` — check current state, last session, next feature
2. Read `feature-list.json` — find next `"failing"` feature in order
3. Read the feature's SRS acceptance criteria and design section
4. Check `dependencies[]` — all must be `"passing"` before starting

## Bootstrap

Activate environment before any work:

```bash
source ~/.nvm/nvm.sh && nvm use 20
```

## Environment Commands

```bash
# Activate Node.js environment
source ~/.nvm/nvm.sh && nvm use 20

# Run all tests
npx vitest run

# Run tests with coverage
npx vitest run --coverage

# Run specific test file
npx vitest run src/path/to/file.test.ts

# Mutation testing (full)
npx stryker run

# Mutation testing (incremental — changed files only)
npx stryker run --mutate='src/changed-module.ts'

# Coverage report
npx vitest run --coverage --reporter=text
```

## Service Commands

Refer to `env-guide.md` as the authoritative source for start/stop/restart commands.

- Health check: `curl -f http://localhost:3000/health`
- **Restart Protocol**: Kill → Verify dead → Start → Verify alive (see env-guide.md for full steps)

## Config Management

This project uses `.env` files with `dotenv` for configuration.

To add/update a config value:
1. Add `KEY=value` to `.env` in the project root
2. Add the template line to `.env.example` (no secrets)
3. Reference the key via `process.env.KEY` in code

Required configs are listed in `feature-list.json` → `required_configs[]`. Run `python3 scripts/check_configs.py feature-list.json` to check missing values.

## Config Gate

Before implementing any feature:
1. Run `python3 scripts/check_configs.py feature-list.json --feature <id>`
2. If missing configs → prompt user for values, update `.env`
3. Re-run check until exit 0

## TDD Red

1. Write a failing test FIRST based on the feature's `verification_steps`
2. Each verification step → at least one test case
3. Run: `npx vitest run src/path/to/feature.test.ts`
4. Confirm test FAILS (red) before writing implementation

## TDD Green

1. Write the minimum code to make the failing test pass
2. Run: `npx vitest run src/path/to/feature.test.ts`
3. Confirm test PASSES (green)
4. Repeat Red → Green for each verification step

## Coverage Gate

After all tests pass:

```bash
npx vitest run --coverage
```

**Thresholds:**
- Line coverage ≥ 90%
- Branch coverage ≥ 80%

If below threshold: add tests for uncovered lines/branches, then re-run.

## TDD Refactor

1. Review code for duplication, naming, structure
2. Refactor while keeping all tests green
3. Run full test suite after each refactor: `npx vitest run`

## Mutation Gate

After coverage gate passes:

```bash
# Incremental (recommended — faster)
npx stryker run --mutate='src/changed-files.ts'

# Full (if incremental insufficient)
npx stryker run
```

**Threshold:** Mutation score ≥ 80%

If below threshold: examine surviving mutants, add targeted tests, re-run.

## Verification Enforcement

- Every feature MUST pass through: TDD Red → TDD Green → Coverage Gate → Mutation Gate → Code Review
- No shortcuts. No skipping gates.
- Coverage and mutation gates are checked by the `long-task-quality` skill
- NFR features (category: "non-functional") are exempt from coverage/mutation gates

## Code Review

After all quality gates pass, the `long-task-review` skill checks:
- Implementation matches SRS acceptance criteria
- Code follows design doc architecture
- No regressions in other features

## Examples

After a feature passes all gates:
1. Create a runnable example in `examples/`
2. Update `examples/README.md` with the new example

## Real Test Convention

**Identification method**: File naming convention — test files in `src/**/*.test.ts` or `src/**/*.spec.ts`

**Run only real tests:**
```bash
npx vitest run
```

**Example real test:**
```typescript
import { describe, it, expect } from 'vitest';
import { QueryService } from '../services/query-service';

describe('QueryService.searchContext', () => {
  it('should return results sorted by cosine similarity', async () => {
    // Given: stored content with embeddings
    const queryService = new QueryService(mockRepo, mockEmbedding);

    // When: searching for "AI tools"
    const result = await queryService.searchContext('AI tools', 10, 0);

    // Then: results are sorted by similarity descending
    expect(result.results.length).toBeLessThanOrEqual(10);
    for (let i = 1; i < result.results.length; i++) {
      expect(result.results[i - 1].similarity).toBeGreaterThanOrEqual(
        result.results[i].similarity
      );
    }
  });
});
```

## ST Test Cases

After quality gates pass and before code review, generate a test case document for the feature:
1. Create `docs/test-cases/feature-<id>.md` using the template in `docs/templates/st-case-template.md`
2. Each test case traces to a `verification_step` from `feature-list.json`
3. Include preconditions, test steps, expected results, and pass/fail criteria
4. Test cases are used during the System Testing (ST) phase for final validation

## Persist

After each feature completes (all gates pass):
1. Update `feature-list.json` — set feature `status` to `"passing"`
2. Update `task-progress.md` — append session entry with feature ID, status, notes
3. Update `RELEASE_NOTES.md` — add feature to `[Unreleased]` section
4. Git commit all changes

## Critical Rules

1. **Never skip TDD** — every feature goes through Red-Green-Refactor
2. **Never skip quality gates** — coverage AND mutation must pass
3. **Never mark a feature passing without evidence** — test output must prove it
4. **Follow feature order** — respect dependencies and priority
5. **One feature per cycle** — complete one before starting the next
6. **Activate environment first** — always run `source ~/.nvm/nvm.sh && nvm use 20` at session start


*by long task skill*
