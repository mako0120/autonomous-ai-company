# Real loopback TCP baseline — not Centrifuge
The Centrifuge adapter remains unchanged and unverified: local Go 1.23.2 cannot compile its Go >=1.27.0 module, and DNS resolution for dependency downloads is unavailable. Founder's Windows Go 1.27.5 and Centrifuge v0.40.1 startup succeeded earlier, not an integrated transport pass. This isolated lab reuses exact current Go core/session code over TCP and newline-delimited JSON. No browser support, TLS, cross-host networking, public bind, matching preferences, photos, or production security claim. Never expose port 8797 to the internet. Bind fixed to IPv4 loopback. Connection identity is server-assigned; bounded frames, read/write deadlines, capacity guard, per-connection RPC limit, coalesced hints, explicit room scope and disconnect cleanup. Separate server and load-generator processes on the same machine; no actual people or external services. Test exercises 10,000 real TCP connections (not 20,000 users), 5,000 matched pairs, 40-codepoint/120-byte unique text, both participants send every 10 seconds for six actual rounds. Read/ACK is checked for both sides and leave + stale reads for every pair; one cross-room read denial and cross-room sync ownership test. Hints seen are incidental counts, not a delivery-latency or no-loss guarantee. No crash, three-hour, WAN, browser, or full WebSocket trial. No proof of forensic erasure or production-grade admission. Server forcibly terminated after test, not graceful shutdown test.

## Actual execution
Go 1.23.2 Linux; cgroup CPU quota 4 cores, memory limit 4 GiB, per-process FD soft limit 16,384. GOPROXY=off GOTOOLCHAIN=local go test -race -count=1 ./... passed core (1.132s) and session (1.453s); tcp-lab has no Go unit tests; opt-in large synthetic tests not repeated. Actual separate compiled lab processes executed. Exit 0. Tested blob main.go cc419745c9e9c907f43604805bd88d65f5c23ddb, core engine.go 6d7df61e00b5658bf27914f94b98c55b402d6b0e, session/session.go 76802fc8ee6a58678f0fd4dc0d1a8e5728de8b58. Raw output:
```
TCP_LAB_READY capacity=10000
TCP_ADMITTED users=10000 rooms=5000 elapsed=1.708503833s
TCP_ROUND 1 sends=10000 elapsed=293.476029ms
TCP_ROUND 2 sends=20000 elapsed=274.516775ms
TCP_ROUND 3 sends=30000 elapsed=253.223293ms
TCP_ROUND 4 sends=40000 elapsed=300.249303ms
TCP_ROUND 5 sends=50000 elapsed=326.433233ms
TCP_ROUND 6 sends=60000 elapsed=277.303451ms
TCP_LAB_PASS users=10000 rooms=5000 sends=60000 syncs=60000 acks=60000 hints_seen=139877 elapsed=1m1.79702234s
LOAD_RSS_KIB=255924 elapsed=61.87
SERVER_SAMPLED_RSS_KIB=406424
```
180,000 workload RPCs, 210,002 total including admission, ownership and leave/stale checks (derived from executed source). Each sync checked two entries, 120,000 message entries total. No missed ten-second deadlines. 406,424 KiB (~396.9 MiB) server RSS sampled at 2-second intervals, not peak RSS, not including kernel socket buffers; load command maximum RSS 255,924 KiB (~249.9 MiB), not production estimates. 60s after admission plus teardown. No fee or paid API. No public deployment, no main merge.

## Reproduce
From go-core, run go build -o tcp-lab.exe ./cmd/tcp-lab on Windows (or -o tcp-lab on Linux). In separate terminals run ./tcp-lab.exe -mode serve -users 10000 and ./tcp-lab.exe -mode load -users 10000 -rounds 6. Start with 256 on constrained hardware and use the same capacity for both; never test an unrelated running service. Ctrl+C the server when done. Windows execution not yet verified. 1080 rounds can be explicitly selected for 3h; not run here. Lab is not the recommended browser transport. Next gating action remains actual Windows integrated Centrifuge smoke + staged load.
