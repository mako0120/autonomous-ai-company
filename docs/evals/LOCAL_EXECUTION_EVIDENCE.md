# Local reference execution evidence — 2026-12-15
Owner: ChatGPT evaluation; no changes to core or service implementation.
Base PR #5 head: 33f6c7862f7e2235836f6eaa32580e88407e2f25. Environment: Node v22.16.0, Python 3.13.5, SQLite 3.46.1.
Direct raw GitHub fetch in the sandbox failed DNS resolution. The GitHub connector returned the contents; the four reconstructed files matched the Git blob hashes exactly before CLI execution:
- financial-gate-v1.json: 6bc040759b510ff24c42bca49c4b1afd7ae5f4c0
- run-financial-gate.mjs: 655e7ee64777c7ef61639cc03e255ed6b30e0cc6
- product-acceptance-v1.json: 0c15bb38805f5af06fae76c455fd9a1303833431
- run-product-acceptance.mjs: 327bec9fda9da49a090ed74b1181db00bce92a10

Commands from repository root and observed local results:
- node docs/evals/run-financial-gate.mjs — exit 0, 34/34, no failures.
- node docs/evals/run-product-acceptance.mjs — exit 0, 24/24, no failures.
- python docs/evals/run-ledger-reference.py — 8/8 unittest scenarios, exit 0. Expected tested blob: 248d033506eb041298528da4f0d7cc47fa6da10e.
C01–C08 cover competing reservations, concurrent replay, conflicting payload, ambiguous dispatch, simulated stale fencing, overrun, reversal, tenant-scoped lookup. C01 and C02 use independent SQLite connections in two threads against the same temporary file. No provider call occurs; dispatch is a database flag. No actual lease clock, auth, full quota accounting, alert delivery, immutable audit ledger, production DB or distributed failover is implemented here. The prior JSON and README describe earlier runs; this is follow-up evidence of reference experiments, not a change to the production contract. Actual production C01–C08 and CI remain unverified. Independent review required. No added spend.
