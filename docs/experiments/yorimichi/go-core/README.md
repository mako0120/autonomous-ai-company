# YORIMICHI Go room-core experiment
Isolated standard-library-only Go 1.23 module. No Centrifuge dependency installed here; Windows user's Go 1.27.5 was confirmed, Centrifuge installation on Windows is not confirmed. Existing Node app remains unchanged. 256 lock shards, 50,000 room slots, per-slot generation, fixed ring of 21 messages and 5,368 logical bytes, recipient ACK before eviction, explicit backpressure and close clearing. Handles are internal only, predictable and MUST NOT be exposed as auth credentials. No matching/authentication, session lease, photo, X, HTTP/WebSocket/QUIC, cross-host replication, or UI implemented in this module. Do not expose publicly. The load workload reuses one immutable 40-character Japanese string; RSS not representative of diverse actual payloads or real network connections. Reads/ACK assume honest internal consumer; network adapter must enforce cursor ownership and bounds. No time-based session expiry here. This is not a drop-in replacement for Node. No paid dependencies or cloud account.
Run from go-core directory:
- go test -count=1 ./...
- go test -race -count=1 ./... (race support varies on Windows, may require C compiler).
- PowerShell: $env:YORIMICHI_FULL="1"; $env:YORIMICHI_TICKS="20"; go test -v -count=1 ./...
- Remove-Item Env:YORIMICHI_TICKS; go test -v -count=1 ./... to request 108M sends.
Actual Linux Go 1.23.2 runs: race suite PASS (1.111s, full workload skipped by default); 50k rooms x20 ticks, 2M sends and 2M read+ACK, PASS, 1.114422327s engine elapsed, retained 1,050,000 entries / 260,400,000 logical bytes then all cleared. GNU time max RSS 96,368 KiB for test command, not production heap. Initial 108M run interrupted by tool time limit after logged 60,100,000 sends and corresponding receipts; not a full pass. Separate full-run evidence may follow. No network/real three-hour test, no deployment or spend.

## Full run completed — supersedes interrupted attempt
The exact committed Go module and test source were built with Go 1.23.2 Linux and GOPROXY=off, GOTOOLCHAIN=local. Executed compiled Go test binary, YORIMICHI_FULL=1, YORIMICHI_TICKS unset. Exit 0, final output:
```
RESULT sends=108000000 receipts=108000000 rooms=50000 retained=1050000 logicalBytes=260400000 elapsed=48.18412682s
--- PASS: TestFullWorkload (48.18s)
PASS
```
GNU time maximum RSS 104756 KiB (102.3 MiB), elapsed 48.19s, user 49.39s, system 0.33s. 108M actual in-process sends and 108M checked reads/ACKs, all room state and logical counters zero after close. A single repeated immutable text payload and immediate recipient read/ACK, sequential synthetic workload; no TCP/WebSocket/SSE, user/session matching, heterogeneous messages, delayed recipients, wall-clock 3-hour soak, or real network capacity claim. No Centrifuge install, external API, or deployment. Source blobs exactly match tested local files: go.mod 0b88c222ba2b80b825b2636fc12132db6001ebbe, engine.go 6d7df61e00b5658bf27914f94b98c55b402d6b0e, engine_test.go 8b60bc6868071aa8d844ba31ee0b795416593b1b.
