# Offline interaction reference — 2026-12-15
Owner: ChatGPT (product design and acceptance), Issue #4. Scope: docs/design only; does not replace Claude's apps or engine packages, does not amend the API contract. Base: 4f6d0615babc8d2674afcc093f9ee98513d9945b. No deployment or paid calls.

Open studio-flow-reference.html locally in a browser for an interaction review. It is a single self-contained file, no install, backend, network requests, localStorage, cookies, analytics, auth or real AI. Inputs are inserted only into textarea.value and status textContent. Use synthetic data. This is a disposable design reference, not a production app. Browser runtime and real E2E were not executed in this cycle.

Prompt flow: goal/context/constraints/output/verification -> editable deterministic template; missing required inputs are rejected. Career flow: confirmed experience/role/strength -> editable template with explicit unfilled facts, no invented achievements or hiring scores. Both provide reset and selection for copying. There is no actual clipboard write. No résumé export or company research.

Reference functions executed in ChatGPT tool runtime before commit: 14/14 checks passed (7 Prompt, 7 Career). Includes literal treatment of HTML-shaped text at the string layer, not a browser XSS proof. The self-test button runs those same functions in the browser when opened. Validate browser behavior, keyboard navigation, screen reader flow, responsive layout, CSP, non-persistence, and actual side effects separately. Claude should use this only for UX review and map acceptance criteria to the real apps, not copy it as production architecture.

No additional spending; independent review of PR #1 and #5 still required. No service launch approved.
