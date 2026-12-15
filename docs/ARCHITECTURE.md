# Architecture proposal (not implemented)
Monorepo: separate service apps from reusable core/auth/billing/AI gateway/contracts/finance/database packages. Shared API contracts use OpenAPI/JSON Schema, versioned changes via PR. Product modules cannot bypass gateway or budgets. Mock providers only in development. Default production configuration denies paid execution.

Provider-neutral interfaces: authenticate/authorize, entitlement, usage reservation, inference, reconciliation. Reserve worst-case cost atomically before dispatch; idempotency keys prevent duplicates; reconcile actual cost and release unused reservations. Tenant isolation, secrets server-side, PII minimization, export and deletion flows; fail closed on unknown state.

Evaluate commercial-use free infrastructure from current official sources before selecting providers. Start local tests and zero-cost demo; no live billing or deployment without approval.
