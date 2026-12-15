# @aico/core — provider-neutral reference core (Issue #3)

Zero-dependency reference implementation of the Studio API candidate (`packages/contracts`). It is the **behavioural specification** that a production store and gateway must match. It is **not** a production backend.

| Module | Responsibility |
|---|---|
| `src/gate.ts` | `decideAdmission` — pure admission decision over server-side facts (financial-gate-v1 semantics, BigInt cash math) and the mapping to API error codes |
| `src/ledger.ts` | Reservation ledger: `RESERVED → DISPATCHING → RECONCILED / UNKNOWN`, `CANCELLED` only before dispatch, cost overrun / cash shortfall opens a circuit that blocks paid work |
| `src/jobs.ts` | `StudioCore`: validation, tenant-scoped idempotency with canonical SHA-256 hash (409 on changed body), entitlement, quota, reservation, enqueue; fenced worker leases; `OUTCOME_UNKNOWN` instead of blind retry |
| `src/http.ts` | `node:http` transport, byte limit before parse, uniform `{code, requestId}` errors, `devTokenAuth` (refuses `NODE_ENV=production`) |

## Safety defaults
- `paidEnabled` defaults to **false**. There is no paid executor and no real provider anywhere in the repository.
- An executor must declare `verified: true` (commercial terms checked against primary sources) to be dispatched. A free executor must have `maxCost === 0n`.
- Client input never supplies tenant, price, provider or quota; unknown fields are rejected by the schema.
- Polling never dispatches. A paid job whose outcome is ambiguous keeps its reservation until `reconcileUnknown` is called with trusted evidence.

## Verified (see PR for CI run)
`node --test "packages/**/*.test.ts"`: financial-gate P01–P20 and E01–E14, sequences C01–C08 (+ variants), and real HTTP round trips validated against `openapi.json`.

## Not implemented or verified (do not claim)
- Persistence. The store is in memory and single-process, so atomicity holds only within one Node event loop. A production DB must re-prove C01–C08 with independent connections.
- Real authentication or sessions, rate limiting, data retention or deletion, log redaction, a durable queue, the worker process, and any provider integration.
- Billing and payments, which are out of scope and need founder approval.
