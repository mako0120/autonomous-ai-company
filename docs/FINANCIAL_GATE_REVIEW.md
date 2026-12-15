# Financial gate — proposed independent acceptance specification
Scope: design and test evidence for Issues #2 and #3; no implementation or provider selection. All numbers in the accompanying JSON are synthetic, not business data.

## Required invariants
1. Cleared, available funds are separate from payment authorization, pending settlement and refunds. Define an accounting window: opening settled funds + cleared receipts minus paid outflows, earmarked reserves, incurred but unsettled liabilities and active reservations. Do not deduct the same cost twice. Use integer minor units or documented finer integer accounting units, never floating-point currency.
2. Authenticated tenant, service and plan must be bound server-side. A canonical request hash plus tenant-scoped idempotency key prevents replay with changed input. Do not disclose another tenant's resource existence.
3. Paid provider calls default to disabled. Require verified provider terms, bounded worst-case cost and sufficient customer quota AND company-wide cash capacity. Reserve both in one serializable transaction or equivalent proven atomic conditional mutation before dispatch. Unknown cost or inconsistent financial state denies new execution.
4. Reservation lifecycle: RESERVED -> DISPATCHING -> RECONCILED / UNKNOWN. CANCELLED is allowed only if no dispatch or proven no liability. A provider timeout is not proof of no liability. Reconcile actual amount with immutable ledger entries. A stale worker cannot use an expired fencing token. For external providers without idempotency, don't claim exactly-once delivery: ambiguous outcomes require reconciliation, not blind retries.
5. Never convert free execution into paid execution automatically. A free quota is a shared capacity limit; admission must also enforce provider request/token limits and abuse controls. Distinguish zero marginal charge from verified commercial-use eligibility.
6. Refunds, chargebacks and cost overruns may create deficits despite preflight controls. Preserve liabilities, stop new paid calls, alert an operator, and record the incident. Do not promise zero financial risk.
7. Financial data, credentials, personal information and provider payloads are not logged to public GitHub.

## Acceptance
Use docs/evals/financial-gate-v1.json: 20 deterministic single-request cases and 8 concurrency/failure scenarios. Proposed error labels may be mapped to stable API codes by contract review. Validate schema, tenant checks, quota and cash boundaries, replay, unknown cost and default-deny. Execute concurrency tests against the actual chosen database using independent workers, not a sequential mock. Prove no provider dispatch on denial, and reconcile ambiguous outcomes using test doubles before any live integration. Record exact SHA, environment, commands, observed results and remaining gaps. Fixtures are not an implementation or proof of atomicity.

## Review boundary
ChatGPT owns acceptance design; Claude/Codex own implementation paths. Any contract change must update test mapping via review. No paid calls or live deployment authorized.
