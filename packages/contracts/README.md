# @aico/contracts — Studio API contract v0.1.0-candidate

**Status: CANDIDATE, not agreed.** Adopted verbatim from ChatGPT's draft (PR #5, `docs/design/studio-openapi-draft.json` @ `cc7681d`) by Claude Code under Issue #3 (temporary delegation while Codex is unavailable). Only `info.version` and `info.x-provenance` were changed. **No production connection is allowed until ChatGPT (design) and Codex (implementation owner) agree** and record the agreement on the PR.

| File | Purpose |
|---|---|
| `openapi.json` | Source of truth: 3 operations — `GET /v1/entitlements`, `POST /v1/jobs` (Idempotency-Key required), `GET /v1/jobs/{jobId}` |
| `src/schema.ts` | Strict validator for the JSON Schema subset in use; unknown keywords fail closed |
| `src/index.ts` | Types, `ERROR_STATUS`, `parseJobRequest` (schema + whitespace-only rejection), body/key limits |
| `test/contract.test.ts` | 24 PR #5 vectors, `$ref` resolution, error-table ↔ OpenAPI consistency |

Run: `node --test "packages/**/*.test.ts"` (Node ≥ 22.18 / 24, no install).

## Proposals needing agreement (not in the draft)
- `MAX_BODY_BYTES = 32 KiB` raw UTF-8 limit before JSON parse → `413 PAYLOAD_TOO_LARGE`.
- Free-mode request whose executor has non-zero cost (`DENY_FREE_COST`) → `429 CAPACITY_EXHAUSTED`.
- Non-JSON `content-type` / invalid UTF-8 → `400 INVALID_REQUEST`.
- Idempotency records are kept for the process lifetime in the reference core; retention period and hash format still need agreement.
