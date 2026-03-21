# Feature Detailed Design: Logger module (Feature #4)

**Date**: 2026-03-22
**Feature**: #4 — Logger module
**Priority**: high
**Dependencies**: [#1 (passing), #3 Config module (passing)]
**Design Reference**: docs/plans/2026-03-22-athena-design.md (NFR-004, pino ^9.7.0)
**SRS Reference**: NFR-004 (Structured JSON Logging)

## Context

Pino-based JSON structured logger. All log output is JSON with timestamp, level, message, and optional context fields. Configurable log level via LOG_LEVEL env var.

## Interface Contract

| Method | Signature | Preconditions | Postconditions | Raises |
|--------|-----------|---------------|----------------|--------|
| `createLogger` | `createLogger(options?: {level?: string}) -> pino.Logger` | None | Returns a pino logger instance with JSON output | Never throws |
| `logger` | Exported singleton | Config module loaded | Pino logger at config.logLevel | N/A |

## Algorithm / Core Logic

N/A — pure delegation to pino. `createLogger` passes `level` to `pino()`.

## State Diagram

N/A — stateless feature.

## Test Inventory

| ID | Category | Traces To | Input / Setup | Expected | Kills Which Bug? |
|----|----------|-----------|---------------|----------|-----------------|
| A1 | happy path | VS-1 | LOG_LEVEL=info, logger.info('test message', {key:'value'}) | JSON output with level=30, msg='test message', key='value', timestamp | Wrong log format |
| A2 | happy path | VS-3 | LOG_LEVEL=debug, logger.debug('detail') | JSON output with level=20 | Debug not enabled |
| B1 | boundary | VS-2 | LOG_LEVEL=warn, logger.info('test') | No output produced | Level filtering broken |
| B2 | boundary | — | No LOG_LEVEL set | Defaults to 'info' level | Missing default |
| B3 | boundary | VS-1 | JSON output validity | Output parseable as JSON | Non-JSON output |

Negative ratio: 2/5 = 40% ✓
