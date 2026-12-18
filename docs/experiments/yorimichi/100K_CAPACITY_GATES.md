# YORIMICHI: 100,000 concurrent-user capacity gates (research only)

Status: proposed acceptance specification, **NOT evidence of 100k sockets**. Branch base: PR #15 head `30b9f5a`. Owner: ChatGPT, docs-only; Go transport implementation stays with its existing owner. Local-only, no cloud spend, public bind or live user traffic.

## Exact workload and arithmetic

Assumption: 100,000 connected users, all paired into 50,000 rooms; each user sends one **40-character message every 10 seconds** continuously for 3 hours (10,800 seconds). The payload is Unicode characters, not necessarily 40 bytes. This yields 10,000 messages/second, 108,000,000 messages in 3 hours, and 108,000,000 intended peer deliveries. If every message is echoed to its sender, outbound deliveries double. If each user polls once per 10 seconds, add 10,000 reads/second; if ACK once per read, add 10,000 ACKs/second. The current harness sends, reads and ACKs once per user per round; **its request rate is not just the message rate**.

Wire costs must be measured, not inferred from 40 characters. Example budget: at an *assumed* 256 bytes outbound per delivery, 10k/s is 2.56 MB/s payload+framing before TLS, TCP/IP and retransmits. At 1,024 bytes it is 10.24 MB/s. Actual bytes/connection and server egress are required evidence. A 40-character Japanese test string can occupy 120 UTF-8 bytes before JSON and WebSocket overhead.

## Existing evidence vs missing proof

- Go-core/session tests are in-process and synthetic; passing does not prove WebSocket capacity.
- Existing local SSE test reached 5,000 connections in a burst, **not** 5,000 complete chat sessions, not Centrifuge, and not a 3-hour soak.
- Existing `go-transport/test-ws-load.mjs` limits clients to 5,000 and pairs sequentially; it is a bounded local test, **not** a 100,000-user harness.
- Existing adapter docs explicitly say actual Centrifuge build/connection tests were not verified in the original Linux environment. Treat founder Windows output as evidence only when logs are captured.
- Do not multiply single-process or SSE numbers to claim 100k.

## Phased validation gates

| Gate | Scale and duration | Required evidence | Stop condition |
| --- | --- | --- | --- |
| G0 | Windows localhost, 4–50 sockets, 2 min | Exact Go/Node versions, module integrity, successful WebSocket RPC and pair isolation | Build fails, unauthorized room read, unexpected remote bind |
| G1 | 256 sockets, 5 min | Connection success, 40-char payload integrity, p50/p95/p99 round latency, disconnect and reconnect behavior | Any cross-room leak, missing delivery, unbounded queue |
| G2 | 1,000 sockets, 15 min | Per-process CPU/RSS/heap, FD count, connection admission, success/error counts, clean shutdown | Memory or FD monotonic leak, sustained queue growth |
| G3 | 5,000 sockets, 30 min | Complete chat send/read/ACK at 10-sec cadence; reproducible 3 runs | Missed deadline, stale scope access, unacceptable latency |
| G4 | 10,000 sockets, 1 h, isolated authorized test environment | Distributed client generators, TLS/edge cost model, per-node and aggregate telemetry | Any privacy/security failure, resource ceiling |
| G5 | 50,000 sockets, 3 h | Multi-node room routing, failure injection, reconnect storm, 5,000 msgs/sec steady-state | Split-brain pairing, lost authorization, unsustainable cost |
| G6 | 100,000 sockets, 3 h | 10,000 msgs/sec steady-state, 108M sent, room isolation, complete logs, user-perceived latency | Any severe safety or security violation; service saturation |

G4–G6 are **design gates only** and require explicit infrastructure budget, operator authorization and a separate distributed load-test design. Do not run them against a public service or production endpoint.

## Metrics required for each real-socket run

Record: git SHA; OS, CPU, memory, Go and Node versions; server bind; exact command; start/end UTC; users admitted and failed; rooms formed; messages attempted, accepted, delivered, read and ACKed; duplicate and lost counts; stale-scope rejection; connection drops; p50/p95/p99 latency; server-only RSS/heap and CPU; client-generator RSS/CPU; FD usage; bytes in/out; shutdown time; and raw error logs. Label simulated metrics separately from network-observed metrics.

## Test-harness correctness gates before any larger claim

1. Reject odd/invalid user counts, unapproved targets, non-loopback URLs and missing local health check. Require explicit opt-in for all load tests.
2. Use a monotonic clock and a fixed 10-second schedule; count missed deadlines as failures rather than silently shifting rounds.
3. Track send, read, ACK and actual receipt separately; never infer successful delivery from send acceptance.
4. Detect any pair scope collision, unauthorized cross-room read, message ordering or duplication error, and post-leave access.
5. Bound client and server memory, pending RPCs, write buffers, session history and retries; expose backpressure counters.
6. On partial admission failure, close every successfully opened socket; verify no leaked connections or test child processes.
7. Include peer-disconnect during send, reconnect storm, process restart and delayed ACK; do not claim secure deletion of data without a verified lifecycle model.
8. Keep a single-machine load result distinct from distributed production capacity. Validate multi-node routing and affinity independently.

## Privacy, abuse and commercialization blockers

A public anonymous photo-capable chat requires abuse prevention, reporting/blocking, age-appropriate controls, retention/deletion policy, content safety, user consent and incident response. The prototype's lack of reporting is not a production-safe default. Free development does not imply zero operating costs at 100k connections. Before launch, measure egress, compute, observability, moderation and support costs against revenue assumptions.

## Next executable local checkpoint

On the founder's Windows machine, from `docs/experiments/yorimichi/go-transport`, run the existing `run-local-check.ps1` under the local execution policy; preserve the actual output and confirm `YORIMICHI_WEBSOCKET_PASS` and `YORIMICHI_LOCAL_CHECK_PASS`. Then use the existing bounded `test-ws-load.mjs` with `YORIMICHI_LOAD_CLIENTS=256` and `YORIMICHI_LOAD_ROUNDS=6`, only against the already running localhost adapter. **These commands have not been run in this change.** If the adapter build fails, stop and report the actual compiler output rather than claiming a benchmark.
