# Local isolated verification — 2026-12-18

A local Linux container (Go 1.23.2) executed **isolated, reconstructed copies** of the RPC guard algorithm and two focused tests:

```sh
GO111MODULE=off go test -race -count=1 -v
```

Result: **PASS**, 2 tests; a 1,000-goroutine burst with 8 available slots admitted 8, rejected 992, and returned to 0 active operations; invalid limits and slot reuse were also checked.

**Scope warning:** this was not a checkout or test of the entire GitHub branch. The isolated source was manually reconstructed from the branch's guard logic, so it is not byte-for-byte repository verification. This does not validate Centrifuge integration, full `go test ./...`, Windows launcher, or real WebSocket load. The separate local `yorimichi-chat-v2` Go module also passed `go test ./...` and `go test -race ./...`; it is **not** the same module as the GitHub `go-transport` directory.

Next required verification: checkout the actual branch and run `go test -race ./...` in `go-transport`, then opt-in localhost real WebSocket tests with captured evidence.
