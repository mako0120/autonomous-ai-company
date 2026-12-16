# Studio async draft-preservation acceptance gate

Issue: #16. Dependent implementation: PR #8 (Claude-owned). Status: SPEC ONLY / NOT EXECUTED.
Base: `chatgpt/bootstrap-v3` at `8a0e1f050da9fe5327557065687a4f068bb6c63d`.
Scope: local-only Prompt Studio and Career Studio, no provider or customer data.

## Invariants

1. User-edited draft content MUST NOT be silently overwritten by an asynchronous job result, even if editing starts after submission.
2. Result commits MUST be associated with their original input snapshot; any input changes while a job is pending must be indicated as stale.
3. An older result MUST NOT replace a newer result or an explicitly preserved user draft.
4. A failed, timed-out, or rejected request MUST NOT erase a draft, nor report success.
5. Duplicate submit, reset, tab switch and navigation actions must not produce ambiguous UI state.
6. No paid execution, remote calls, or production activation in tests.

## Deterministic test matrix

| ID | Setup and action | Expected outcome |
| --- | --- | --- |
| ASYNC-01 | Create draft A. Submit B; hold response. Edit draft manually to C; release B response. | C remains unchanged, B result is not silently committed. Explicit opt-in confirmation or non-destructive separate preview is acceptable. |
| ASYNC-02 | Submit input A; hold response. Change input to B; release A. | Output clearly marked as based on A / stale relative to B; never represented as generated from B. |
| ASYNC-03 | Submit A; trigger a second submit B before A resolves, using controlled delayed responses; resolve B first, then A. | Only the latest intended result may become current; A cannot replace B. If UI disables parallel submission, assert B is not dispatched and explain the blocked action. |
| ASYNC-04 | Start pending request; reset input form; edit existing draft; resolve request. | Form reset does not erase the edited draft; pending response cannot silently overwrite it. |
| ASYNC-05 | Start pending request; switch Prompt/Career tabs; complete request. | Response appears only in its originating service panel; no cross-service draft mutation. |
| ASYNC-06 | Start pending request; inject 429/500/network failure/timeout. | Existing draft remains intact; visible error; submit is enabled again. |
| ASYNC-07 | Generate and manually edit draft; submit with no pending request. Decline overwrite confirmation. | Edited draft remains intact and no replacement occurs. |
| ASYNC-08 | Generate and manually edit draft; submit and accept replacement; edit draft again before response. | A new edit after confirmation still requires preservation or a second explicit response-time confirmation. |
| ASYNC-09 | Submit valid input; during pending request type whitespace-only required field; release response. | Stale state and validation accurately reflect current input, without claiming the old result was produced from new input. |
| ASYNC-10 | Complete generation, then press Copy after editing output. | Clipboard contains current edited draft, not stale generatedText. |

## Implementation guidance (non-binding)

Use a monotonic request identifier and a draft revision counter. Capture the input snapshot at dispatch. At response commit, compare the draft revision and active request identifier; if changed, preserve user text and show a non-destructive result preview or ask for explicit confirmation. Never rely only on a pre-request confirmation. Ensure errors and timeouts settle the busy state. Use controlled deferred HTTP responses in browser tests rather than arbitrary sleeps.

## Verification and release gate

- Claude owns UI code and browser E2E changes under `apps/`; ChatGPT owns this acceptance spec.
- Execute ASYNC-01 through ASYNC-10 in a real browser against the local server, with evidence of pass/fail per case and a CI run if feasible.
- Re-run existing Node/contract/scope tests and confirm no regressions.
- Independent reviewer checks the actual changed SHA; green CI alone is not a merge approval.
- Do not merge or deploy until dependencies, security, privacy and founder approval gates are met.

## Local server Host-header and DNS-rebinding acceptance gate (security addendum)

This is a **potential** vulnerability identified in source review, not an exploited incident. The server binds loopback and serves an HTML-embedded dev bearer token. Binding alone does not guarantee protection against DNS rebinding when an unexpected hostname is accepted as `Host`.

| ID | Setup and action | Expected outcome |
| --- | --- | --- |
| HOST-01 | Start server on an ephemeral loopback port. GET `/` with expected `Host: 127.0.0.1:<port>`. | Normal local UI loads and dev token works only in the intended origin. |
| HOST-02 | Connect to 127.0.0.1:<port> but send `Host: attacker.example:<port>`. | Request rejected before any HTML/dev token is returned; no token in response. |
| HOST-03 | Repeat unexpected Host on `/v1/entitlements` and `/v1/jobs`, with and without a valid dev token. | Rejected consistently before application routing; no API result leaks. |
| HOST-04 | Send malformed, missing, alternate-port, or multi-valued Host headers. | Fail closed, except explicitly documented canonical local hosts. |
| HOST-05 | From an actual browser with a controlled test hostname resolving to loopback, attempt to fetch the local HTML and read token. | Host validation blocks token retrieval regardless of browser private-network protections. |
| HOST-06 | Send cross-origin state-changing POST with an untrusted Origin. | Denied if Origin checking is enabled; otherwise document why Host+token gating is sufficient for the local-only threat model. |

Implementation is Claude-owned under `apps/`; tests must use only synthetic local data. No external attack target, no production deployment. These scenarios are **not yet executed**. Re-run the existing smoke, browser and scope tests after remediation.
