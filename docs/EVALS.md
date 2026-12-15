# Acceptance checks
- Build, lint, types, unit, contract, integration and E2E tests.
- No cross-tenant reads or writes; invalid auth rejected; logs redact PII.
- Zero paid provider requests without cleared funds, entitlement, atomic reservation and explicit enablement.
- Concurrent requests cannot exceed budgets; retry/idempotency and failure recovery tested.
- Agent ownership and task conflicts checked; independent reviewer is not the author.
- Product output grounded in supplied facts; no invented user achievements or unverified quality scores.
- Report measured results only; mocks do not prove live integration.
