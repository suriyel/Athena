# Feature Detailed Design: MCP Server setup (Express + SDK) (Feature #15)

**Date**: 2026-03-22
**Feature**: #15 — MCP Server setup (Express + SDK)
**Priority**: high
**Dependencies**: #1 (Project skeleton), #3 (Config module), #4 (Logger module)
**Design Reference**: docs/plans/2026-03-22-athena-design.md § 4.1
**SRS Reference**: FR-001, FR-002, FR-003, FR-004 (MCP transport layer)

## Context

This feature establishes the Express HTTP server with MCP Streamable HTTP transport. It creates the McpServer instance, registers POST/GET /mcp routes for JSON-RPC messaging and SSE streaming, and handles session management. This is the foundation layer that all MCP tool features (#17, #18, #19) build upon.

## Design Alignment

- **Key classes**: `McpServerSetup` — creates Express app via `createMcpExpressApp()`, instantiates `McpServer`, creates per-session `StreamableHTTPServerTransport`, registers POST /mcp and GET /mcp routes, DELETE /mcp for session teardown
- **Interaction flow**: POST /mcp (initialize) → create transport → McpServer.connect(transport) → response with session ID; POST /mcp (with session) → route to existing transport; GET /mcp (with session) → SSE stream; DELETE /mcp → close transport
- **Third-party deps**: `@modelcontextprotocol/sdk@^1.12.0` (McpServer, StreamableHTTPServerTransport, createMcpExpressApp), `express@^5.1.0`
- **Deviations**: None

## SRS Requirement

Feature #15 implements the transport layer underpinning FR-001 through FR-004. The verification steps are:

- **VS-1**: Given the server is started on port 3000, when a POST /mcp request with a valid MCP initialize message is sent, then the server responds with a valid MCP initialize response and a session ID
- **VS-2**: Given an active MCP session, when a GET /mcp request with the session ID header is sent, then the server establishes an SSE stream
- **VS-3**: Given an invalid session ID, when a POST /mcp request is sent, then the server responds with HTTP 400 and an error JSON

## Component Data-Flow Diagram

```mermaid
flowchart LR
    subgraph External
        CLIENT["MCP Client"]
    end

    subgraph "McpServerSetup"
        APP["Express App<br/>(createMcpExpressApp)"]
        ROUTE_POST["POST /mcp<br/>Route Handler"]
        ROUTE_GET["GET /mcp<br/>Route Handler"]
        ROUTE_DELETE["DELETE /mcp<br/>Route Handler"]
        SESSIONS["transports Map<br/>Map&lt;string, Transport&gt;"]
        FACTORY["createTransport()<br/>StreamableHTTPServerTransport"]
    end

    subgraph Dependencies
        MCP_SERVER["McpServer<br/>(@modelcontextprotocol/sdk)"]
        CONFIG["Config<br/>(Feature #3)"]
        LOGGER["Logger<br/>(Feature #4)"]
    end

    CLIENT -->|"HTTP POST (JSON-RPC)"| APP
    CLIENT -->|"HTTP GET (SSE)"| APP
    CLIENT -->|"HTTP DELETE"| APP
    APP --> ROUTE_POST
    APP --> ROUTE_GET
    APP --> ROUTE_DELETE
    ROUTE_POST -->|"isInitialize? create"| FACTORY
    FACTORY -->|"StreamableHTTPServerTransport"| SESSIONS
    ROUTE_POST -->|"lookup sessionId"| SESSIONS
    SESSIONS -->|"transport.handleRequest(req, res, body)"| MCP_SERVER
    ROUTE_GET -->|"lookup sessionId"| SESSIONS
    ROUTE_DELETE -->|"lookup & close"| SESSIONS
    CONFIG -->|"port"| APP
    LOGGER -->|"log events"| ROUTE_POST
```

## Interface Contract

| Method | Signature | Preconditions | Postconditions | Raises |
|--------|-----------|---------------|----------------|--------|
| `createMcpServerSetup` | `createMcpServerSetup(config: { port: number }): McpServerSetup` | Config loaded | Returns McpServerSetup instance with McpServer and Express app configured | — |
| `start` | `start(): Promise<http.Server>` | Instance created, not already started | Express server listening on configured port; returns http.Server | Error if port in use |
| `stop` | `stop(): Promise<void>` | Server is started | All transports closed, http server closed, sessions map cleared | — |
| `getApp` | `getApp(): Express` | Instance created | Returns the Express app (for testing with supertest) | — |
| `getMcpServer` | `getMcpServer(): McpServer` | Instance created | Returns the McpServer instance (for tool registration by other features) | — |
| POST /mcp handler | `(req, res) => void` | Express app running | If initialize msg: creates transport, connects McpServer, returns response with mcp-session-id. If existing session: delegates to transport.handleRequest. If invalid session: 400 error JSON. | — |
| GET /mcp handler | `(req, res) => void` | Express app running, valid session | Establishes SSE stream via transport.handleRequest | 400 if no session ID; 404 if session not found |
| DELETE /mcp handler | `(req, res) => void` | Express app running | Closes transport for session, removes from map, returns 200 | 400 if no session ID; 404 if session not found |

**Design rationale**:
- `getApp()` exposed for supertest-based testing without starting a real server
- `getMcpServer()` exposed so Features #17-19 can register tools on the shared McpServer instance
- Session management uses an in-memory Map — sufficient for single-user, single-process system (CON-001)
- `createMcpExpressApp()` from SDK handles DNS rebinding protection by default

## Internal Sequence Diagram

```mermaid
sequenceDiagram
    participant C as MCP Client
    participant R as POST /mcp Handler
    participant S as Sessions Map
    participant F as createTransport
    participant T as StreamableHTTPServerTransport
    participant M as McpServer

    Note over C,M: Happy Path — Initialize

    C->>R: POST /mcp {method:"initialize",...}
    R->>R: isInitializeRequest(body)
    R->>F: new StreamableHTTPServerTransport({sessionIdGenerator})
    F-->>R: transport
    R->>M: mcpServer.connect(transport)
    R->>S: set(transport.sessionId, transport)
    R->>T: transport.handleRequest(req, res, body)
    T-->>C: 200 {result:{...}, sessionId in header}

    Note over C,M: Happy Path — Subsequent Request

    C->>R: POST /mcp {method:"tools/call",...} + mcp-session-id header
    R->>R: isInitializeRequest(body) → false
    R->>R: extract sessionId from header
    R->>S: get(sessionId)
    S-->>R: transport
    R->>T: transport.handleRequest(req, res, body)
    T-->>C: 200 {result:{...}}

    Note over C,M: Error Path — Invalid Session ID

    C->>R: POST /mcp {method:"tools/call",...} + mcp-session-id: "bad-id"
    R->>R: isInitializeRequest(body) → false
    R->>R: extract sessionId from header
    R->>S: get("bad-id")
    S-->>R: undefined
    R-->>C: 400 {error: "Invalid or missing session ID"}
```

## Algorithm / Core Logic

### POST /mcp Route Handler

#### Flow Diagram

```mermaid
flowchart TD
    A[Receive POST /mcp] --> B{Has JSON body?}
    B -->|No| C[Return 400 Bad Request]
    B -->|Yes| D{isInitializeRequest?}
    D -->|Yes| E[Create new StreamableHTTPServerTransport]
    E --> F[McpServer.connect transport]
    F --> G[Store transport in sessions map]
    G --> H[transport.handleRequest req, res, body]
    H --> I[Set onclose to cleanup session]
    I --> J[Return response]
    D -->|No| K{Has mcp-session-id header?}
    K -->|No| L[Return 400 Invalid or missing session ID]
    K -->|Yes| M{Session exists in map?}
    M -->|No| N[Return 400 Invalid or missing session ID]
    M -->|Yes| O[transport.handleRequest req, res, body]
    O --> J
```

#### Pseudocode

```
FUNCTION handlePostMcp(req: Request, res: Response)
  body = req.body
  IF body is not valid JSON-RPC
    RETURN res.status(400).json({jsonrpc:"2.0", error:{code:-32700, message:"Parse error"}})

  IF isInitializeRequest(body)
    transport = new StreamableHTTPServerTransport({ sessionIdGenerator: () => randomUUID() })
    transport.onclose = () => sessions.delete(transport.sessionId)
    AWAIT mcpServer.connect(transport)
    sessions.set(transport.sessionId, transport)
    AWAIT transport.handleRequest(req, res, body)
    logger.info("MCP session created", { sessionId: transport.sessionId })
  ELSE
    sessionId = req.headers["mcp-session-id"]
    IF NOT sessionId
      RETURN res.status(400).json({jsonrpc:"2.0", error:{code:-32600, message:"Invalid or missing session ID"}})
    transport = sessions.get(sessionId)
    IF NOT transport
      RETURN res.status(400).json({jsonrpc:"2.0", error:{code:-32600, message:"Invalid or missing session ID"}})
    AWAIT transport.handleRequest(req, res, body)
END
```

#### Boundary Decisions

| Parameter | Min | Max | Empty/Null | At boundary |
|-----------|-----|-----|------------|-------------|
| `body` | valid JSON-RPC object | — | null/undefined → 400 Parse error | single message or batch array both valid |
| `mcp-session-id` header | UUID string | — | missing → 400 error for non-init requests | empty string → treated as missing |
| `port` | 1 | 65535 | uses config.port (default 3000) | 0 → OS assigns random port (valid for testing) |

#### Error Handling

| Condition | Detection | Response | Recovery |
|-----------|-----------|----------|----------|
| No/invalid body on POST | body is null/undefined | 400 JSON-RPC parse error | Client resends valid request |
| Missing session ID on non-init | header missing or empty | 400 "Invalid or missing session ID" | Client re-initializes |
| Unknown session ID | sessions.get returns undefined | 400 "Invalid or missing session ID" | Client re-initializes |
| Port already in use | EADDRINUSE on server.listen | Error propagated from start() | Caller changes port or kills blocking process |
| Transport close | onclose callback fires | Remove from sessions map | Automatic cleanup |

### GET /mcp Route Handler

#### Pseudocode

```
FUNCTION handleGetMcp(req: Request, res: Response)
  sessionId = req.headers["mcp-session-id"]
  IF NOT sessionId
    RETURN res.status(400).json({jsonrpc:"2.0", error:{code:-32600, message:"Invalid or missing session ID"}})
  transport = sessions.get(sessionId)
  IF NOT transport
    RETURN res.status(404).json({jsonrpc:"2.0", error:{code:-32600, message:"Session not found"}})
  AWAIT transport.handleRequest(req, res)
END
```

### DELETE /mcp Route Handler

#### Pseudocode

```
FUNCTION handleDeleteMcp(req: Request, res: Response)
  sessionId = req.headers["mcp-session-id"]
  IF NOT sessionId
    RETURN res.status(400).json({jsonrpc:"2.0", error:{code:-32600, message:"Invalid or missing session ID"}})
  transport = sessions.get(sessionId)
  IF NOT transport
    RETURN res.status(404).json({jsonrpc:"2.0", error:{code:-32600, message:"Session not found"}})
  AWAIT transport.close()
  sessions.delete(sessionId)
  res.status(200).end()
END
```

## State Diagram

```mermaid
stateDiagram-v2
    [*] --> NoSession: Server started
    NoSession --> ActiveSession: POST /mcp (initialize)
    ActiveSession --> ActiveSession: POST /mcp (tool call, etc.)
    ActiveSession --> ActiveSession: GET /mcp (SSE stream)
    ActiveSession --> NoSession: DELETE /mcp
    ActiveSession --> NoSession: transport.onclose (client disconnect)
```

## Test Inventory

| ID | Category | Traces To | Input / Setup | Expected | Kills Which Bug? |
|----|----------|-----------|---------------|----------|-----------------|
| T1 | happy path | VS-1 | POST /mcp with `{jsonrpc:"2.0",id:1,method:"initialize",params:{protocolVersion:"...",capabilities:{},clientInfo:{name:"test",version:"1.0"}}}` | 200 response with `result` containing `serverInfo`, `capabilities`, `protocolVersion`; `mcp-session-id` header present | Missing transport creation on initialize |
| T2 | happy path | VS-2 | GET /mcp with valid mcp-session-id header (after T1 init) | SSE stream established (response headers include content-type text/event-stream or transport handles it) | GET route not delegating to transport |
| T3 | error | VS-3 | POST /mcp with `{jsonrpc:"2.0",id:2,method:"tools/list"}` + `mcp-session-id: "nonexistent-uuid"` | 400 with JSON error containing "Invalid or missing session ID" | Missing session lookup validation |
| T4 | error | §Interface Contract Raises | POST /mcp with `{jsonrpc:"2.0",id:2,method:"tools/list"}` + no mcp-session-id header | 400 with JSON error containing "Invalid or missing session ID" | Missing header presence check |
| T5 | boundary | §Algorithm boundary | POST /mcp with empty body | 400 error (parse error or bad request) | Missing body validation |
| T6 | happy path | §Interface Contract | Call `getApp()` on setup instance | Returns Express app instance (truthy, has `use` method) | Missing app accessor |
| T7 | happy path | §Interface Contract | Call `getMcpServer()` on setup instance | Returns McpServer instance (truthy, has `tool` method) | Missing mcpServer accessor |
| T8 | happy path | §Interface Contract | Call `start()` then `stop()` | Server starts listening, then closes cleanly; sessions map is empty after stop | Missing cleanup on stop |
| T9 | error | §Algorithm error handling | DELETE /mcp with mcp-session-id: "nonexistent-uuid" | 404 with JSON error "Session not found" | Missing session check on DELETE |
| T10 | error | §Algorithm error handling | GET /mcp with no mcp-session-id header | 400 with JSON error | Missing header check on GET |
| T11 | happy path | §State Diagram | POST init → DELETE session → POST with old session ID | DELETE returns 200; subsequent POST returns 400 | Session not cleaned up on delete |
| T12 | boundary | §Algorithm boundary | POST /mcp with valid init, extract session ID from response header | mcp-session-id header is a valid UUID string | Session ID not set in response |

**Negative tests: 6/12 = 50% >= 40% threshold**

## Tasks

### Task 1: Write failing tests
**Files**: `src/server/mcp-server-setup.test.ts`
**Steps**:
1. Create test file with imports (vitest, supertest, McpServerSetup)
2. Write tests for each row in Test Inventory:
   - T1: POST /mcp initialize → 200 with valid MCP response + session ID header
   - T2: GET /mcp with valid session → SSE stream (check response initiated)
   - T3: POST /mcp with invalid session ID → 400
   - T4: POST /mcp non-init without session header → 400
   - T5: POST /mcp empty body → 400
   - T6: getApp() returns Express app
   - T7: getMcpServer() returns McpServer
   - T8: start() / stop() lifecycle
   - T9: DELETE with invalid session → 404
   - T10: GET without session header → 400
   - T11: Init → DELETE → reuse old session → 400
   - T12: Session ID is UUID format
3. Run: `npx vitest run src/server/mcp-server-setup.test.ts`
4. **Expected**: All tests FAIL (module not found)

### Task 2: Implement minimal code
**Files**: `src/server/mcp-server-setup.ts`, `src/server/index.ts`
**Steps**:
1. Create `McpServerSetup` class with constructor taking `{ port: number }`
2. In constructor: `createMcpExpressApp()`, `new McpServer(...)`, create sessions Map
3. Register POST /mcp route (initialize check → create transport or lookup session)
4. Register GET /mcp route (session lookup → transport.handleRequest)
5. Register DELETE /mcp route (session lookup → transport.close → cleanup)
6. Implement `start()`, `stop()`, `getApp()`, `getMcpServer()`
7. Export factory function `createMcpServerSetup(config)`
8. Run: `npx vitest run src/server/mcp-server-setup.test.ts`
9. **Expected**: All tests PASS

### Task 3: Coverage Gate
1. Run: `npx vitest run --coverage src/server/`
2. Check line >= 90%, branch >= 80%
3. Record coverage output as evidence.

### Task 4: Refactor
1. Extract session lookup into helper if duplicated across routes
2. Run full test suite: `npx vitest run`

### Task 5: Mutation Gate
1. Run: `npx stryker run --mutate='src/server/mcp-server-setup.ts'`
2. Check mutation score >= 80%
3. Record mutation output as evidence.

### Task 6: Create example
1. Create `examples/15-mcp-server-setup.ts`
2. Update `examples/README.md`
3. Run example to verify.

## Verification Checklist
- [x] All verification_steps traced to Interface Contract postconditions (VS-1→POST handler init, VS-2→GET handler, VS-3→POST handler invalid session)
- [x] All verification_steps traced to Test Inventory rows (VS-1→T1, VS-2→T2, VS-3→T3)
- [x] Algorithm pseudocode covers all non-trivial methods (POST, GET, DELETE handlers)
- [x] Boundary table covers all algorithm parameters (body, session-id, port)
- [x] Error handling table covers all Raises entries (5 conditions)
- [x] Test Inventory negative ratio >= 40% (50%)
- [x] Every skipped section has explicit "N/A — [reason]" (none skipped)
