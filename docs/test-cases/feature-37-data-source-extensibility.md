# Feature #37: Data Source Extensibility (NFR-002) — Test Cases

## Overview
Verify that a new data source can be added with only configuration changes (new adapter class + source_configs row), no changes to pipeline or query code.

## Test Cases

### FUNC-1: New Adapter Registration
**Given**: A new TestAdapter implementing SourceAdapter interface
**When**: Registered in SourceAdapterRegistry with a source_configs row
**Then**: PipelineService.getEnabledAdapters() returns the new adapter

**Verification**:
- `registry.register(testAdapter)` succeeds
- `registry.getEnabledAdapters()` includes the new adapter
- No code changes to PipelineService required

### FUNC-2: New Adapter Fetch Works
**Given**: A registered TestAdapter with enabled source_configs entry
**When**: Calling adapter.fetch(config)
**Then**: Returns RawItem[] with valid data

**Verification**:
- `testAdapter.fetch(config)` returns array of RawItem
- Each item has title, url, content, metadata fields
- No code changes to existing adapters required

### FUNC-3: Multiple New Adapters
**Given**: Two new adapters with source_configs entries
**When**: Both are registered and enabled
**Then**: Both appear in getEnabledAdapters() results

**Verification**:
- Registry handles multiple adapters correctly
- Each adapter's config is paired correctly

### FUNC-4: Adapter Disable Control
**Given**: A registered adapter with disabled source_configs entry
**When**: Calling getEnabledAdapters()
**Then**: The adapter is NOT returned

**Verification**:
- `enabled: false` in source_configs excludes the adapter
- No code changes required to disable a source

### BNDRY-1: Interface Compliance
**Given**: Any object implementing SourceAdapter interface
**When**: Registered with matching source_configs entry
**Then**: Registry accepts and uses it

**Verification**:
- Registry doesn't require specific class hierarchy
- Any SourceAdapter implementation works

### BNDRY-2: Config-Only Extension
**Given**: The existing codebase
**When**: Adding a new data source
**Then**: Only 2 steps required:
1. Create new adapter class implementing SourceAdapter
2. Add row to source_configs table

**Verification**:
- No modifications to PipelineService.ts
- No modifications to QueryService.ts
- No modifications to SourceAdapterRegistry.ts

## Test Results

| Test Case | Status | Notes |
|-----------|--------|-------|
| FUNC-1 | PASS | TestAdapter registered and retrieved |
| FUNC-2 | PASS | fetch() returns valid RawItem[] |
| FUNC-3 | PASS | Multiple adapters work correctly |
| FUNC-4 | PASS | Disabled adapters are excluded |
| BNDRY-1 | PASS | Interface compliance verified |
| BNDRY-2 | PASS | Config-only extension confirmed |

## Summary
NFR-002 (Data Source Extensibility) is verified. Adding a new data source requires only:
1. Implementing the SourceAdapter interface
2. Adding a source_configs database row

No changes to pipeline or query services are required.
