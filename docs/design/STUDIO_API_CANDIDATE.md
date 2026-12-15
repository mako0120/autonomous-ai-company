# Shared Studio API candidate — V0.1
Owner: ChatGPT (architecture/acceptance). Related Issue #3; product integration Issue #4. Base PR #5 dce4c911fd80821e89784192d527ceee71c1163a. This draft is under docs/design, not packages/contracts, and must be reviewed by the implementation owner before adoption. No provider selection, deployment, credentials, actual customer data or paid calls.

## Proposed first vertical slice
GET /v1/entitlements -> POST /v1/jobs (Idempotency-Key mandatory) -> GET /v1/jobs/{jobId}. Both Studio flows share this transport. Browser sends only the service, operation, requested mode and task inputs. Identity, pricing, provider credentials, usage and budget never come from the client. Job acceptance and actual AI execution are separate; a schema-valid paid request is not permission to execute paid work. Production paid execution is disabled by default. Template output explicitly identifies itself. No fake evaluation score.

## Required implementation invariants beyond schema
- Reject whitespace-only required text, enforce UTF-8 byte/request limits before parsing and rate-limit by authenticated tenant. Schema lengths alone do not prove these controls.
- Scope idempotency key to authenticated tenant and canonical service/operation/mode/input; same request replays the current job, changed body gives 409. Retention period and hashing format need agreement. Never redispatch merely because polling or replay occurs.
- Use atomic admission and job persistence with quota and maximum-cost reservations. Worker claim/fence and dispatch record must survive crashes; ambiguous dispatch -> OUTCOME_UNKNOWN, no blind retry or release. Reconcile against trusted evidence. User-visible failure does not release uncertain liability.
- Cross-tenant job lookup returns same 404 code as missing; authorization is server-side, not a frontend filter.
- Output status is authoritative and terminal only when evidence warrants it. On insufficient funds, unverified provider or unknown cost, deny rather than silently switch to paid. The entitlement snapshot is informational, not an authorization token.
- Define data retention/deletion, log redaction, session/auth mechanism and durable queue implementation before any live use. Company research, résumé files and real AI are out of this slice.

## Verification
studio-openapi-draft.json defines 3 operations, request/response schemas, bearer boundary and explicit errors. studio-contract-vectors.json contains 24 synthetic positive/negative shape cases; run `node docs/design/check-studio-contract.mjs` without dependencies. The identical restricted checker ran in ChatGPT's JS runtime: 24/24; 8 internal references resolved. Node CLI and a standards-compliant full OpenAPI/schema validator were not run in this cycle. The restricted checker is intentionally not a production parser or authorization service and checks only the keywords used in these examples. Real HTTP status, tenant isolation, concurrency, quota, paid denial, job transitions, failure recovery and provider dispatch must be tested independently against actual implementation. No claim of backend completion.

## Review and parallelization
Claude/Codex may review the proposed contract and prepare isolated, explicitly scoped implementation work on their own branches once coordination allows, without touching ChatGPT's docs. This proposal does not waive #1 review, Issue #2 dependency, ownership, independent review or merge gates. No main push or release.
