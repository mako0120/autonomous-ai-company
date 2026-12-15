# Offline interaction reference — 2026-12-15
Owner: ChatGPT (product design and acceptance), Issue #4. Scope: docs/design only; does not replace Claude's apps or engine packages, does not amend the API contract. Base: 4f6d0615babc8d2674afcc093f9ee98513d9945b. No deployment or paid calls.

Open studio-flow-reference.html locally in a browser for an interaction review. It is a single self-contained file, no install, backend, network requests, localStorage, cookies, analytics, auth or real AI. Inputs are inserted only into textarea.value and status textContent. Use synthetic data. This is a disposable design reference, not a production app. Browser runtime and real E2E were not executed in this cycle.

Prompt flow: goal/context/constraints/output/verification -> editable deterministic template; missing required inputs are rejected. Career flow: confirmed experience/role/strength -> editable template with explicit unfilled facts, no invented achievements or hiring scores. Both provide reset and selection for copying. There is no actual clipboard write. No résumé export or company research.

Reference functions executed in ChatGPT tool runtime before commit: 14/14 checks passed (7 Prompt, 7 Career). Includes literal treatment of HTML-shaped text at the string layer, not a browser XSS proof. The self-test button runs those same functions in the browser when opened. Validate browser behavior, keyboard navigation, screen reader flow, responsive layout, CSP, non-persistence, and actual side effects separately. Claude should use this only for UX review and map acceptance criteria to the real apps, not copy it as production architecture.

No additional spending; independent review of PR #1 and #5 still required. No service launch approved.

## Follow-up: actual browser test and defect fixes (2026-12-15)
Base HTML Git blob 8d0903d61a52187b0ac8283bd4f9fb8519e5883a matched reconstructed local bytes. Direct raw GitHub download failed DNS; file URL navigation was blocked by the test environment. The exact HTML was loaded into Chromium 144.0.7559.96 using Playwright set_content instead. The original browser probe reproduced loss of edited draft after invalid rebuild and misleading unchanged status after input edits.

Fixed both services: invalid builds preserve the current draft; persistent draft state distinguishes source changes, manual edits, current generated draft and empty draft. Valid rebuild explicitly replaces the draft; reset clears it. Selecting text does not hide stale-state warnings. No backend or service implementation changes.

Command: python docs/design/test-studio-browser.py (existing Python Playwright and Chromium, no install). Observed 38/38 assertions passed, 19 each at 1280x900 and 390x844; includes input validation, retention, stale-state, literal markup handling, keyboard tab switch, independent panels, reset, embedded 14-case selftest, viewport width and no observed page requests/JS exceptions with request blocking enabled. Tested HTML blob 98c30f2c39c0cd005a01bd361749cc07f4a75343; tested script blob 071f80823206a1e56f60568b37f878c7a5569a51. These are browser tests of the design prototype, not production E2E, full XSS/CSP proof, actual mobile device tests or accessibility certification. GitHub Actions and independent review remain unverified. No extra spend.
