# Local isolated verification — 2026-12-18

A local Linux container (Go 1.23.2) executed **isolated, reconstructed copies** of the RPC guard algorithm and two focused tests:

```sh
GO111MODULE=off go test -race -count=1 -v
```

Result: **PASS**, 2 tests; a 1,000-goroutine burst with 8 available slots admitted 8, rejected 992, and returned to 0 active operations; invalid limits and slot reuse were also checked.

**Scope warning:** this was not a checkout or test of the entire GitHub branch. The isolated source was manually reconstructed from the branch's guard logic, so it is not byte-for-byte repository verification. This does not validate Centrifuge integration, full `go test ./...`, Windows launcher, or real WebSocket load. The separate local `yorimichi-chat-v2` Go module also passed `go test ./...` and `go test -race ./...`; it is **not** the same module as the GitHub `go-transport` directory.

Next required verification: checkout the actual branch and run `go test -race ./...` in `go-transport`, then opt-in localhost real WebSocket tests with captured evidence.

## Node.js evidence-gate test (additional verification)

The exact text of the branch's `load-evidence-gate.mjs` and `load-evidence-gate.test.mjs` was reconstructed in a local Linux workspace, then run with Node.js v22.16.0:

```sh
node --test load-evidence-gate.test.mjs
```

Observed TAP summary: **9 tests, 9 passed, 0 failed**, duration ~122ms. Coverage includes complete lifecycle, missing ACK, excessive latency/lateness, missing metrics/overflow, invalid thresholds, no evidence, forged round percentile, fractional counters and negative durations.

Scope: this is a reconstructed-source unit test, **not a Git checkout**, CI run, real WebSocket benchmark, or full Go integration test. Results should be independently reproduced against the checked-out PR head before merge.
