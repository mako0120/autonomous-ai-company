# YORIMICHI: 100,000 concurrent-user distributed architecture (design proposal)

Status: **design only, not deployed, not validated**. Keep the existing Go/Centrifuge loopback adapter unchanged; it has a deliberate 5,000-user admission cap and is not Internet-safe. No promise of zero-cost production at 100k.

## Workload and acceptance criteria
- 100,000 simultaneous WebSocket clients, 50,000 anonymous 1:1 pairs.
- Each client sends 40 characters every 10 seconds for three hours: 10,000 outbound user messages/s average; **108,000,000** sends in three hours; up to 100,000 simultaneous send attempts at a tick. Delivery to the counterpart is an additional 10,000 outbound deliveries/s average, excluding protocol overhead, keepalives and reconnects.
- Must test staggered and synchronized arrivals, 0.1 ms bursts, 10% and 100% reconnect storms, slow readers, node termination, message dedupe, disconnect/leave cleanup, stale matches and privacy isolation.
- Initial provisional SLOs (not achieved): >=99.9% correctly paired deliveries within 2 seconds, no cross-pair delivery, no unbounded queues, <1% unexpected disconnects over 3h; revisit with measured results. Do not equate send acknowledgment with successful peer receipt.

## Logical data plane
```text
WebSocket clients
  -> TLS edge / L4 or WS-aware L7 load balancer
    -> Go/Centrifuge gateway shards (bounded connections, admission, per-user rate limit)
      -> authenticated internal match service (atomic pair creation / fencing epochs)
      -> bounded message router (target user's current gateway; ack + idempotency)
      -> ephemeral presence/session store (TTL + lease/version; no chat history)
      -> metrics, tracing, alerts (no raw messages)
```
Do not assume a single VM can handle 100k sockets. Start with capacity measurements per gateway; calculate shard count as `ceil(100000 / measured_safe_connections_per_gateway)` plus failover headroom. Ensure total CPU, RAM, bandwidth, network conntrack and file descriptor limits are tested, not inferred.

## Correctness and privacy invariants
1. Each session has an unpredictable opaque ID, short-lived authentication credentials and a single active gateway lease; **never trust client-supplied peer IDs**.
2. Match assignment is atomic, exactly two distinct live users per pair, and tagged with a monotonically increasing match epoch. Stale send/leave events must not affect a later match.
3. Message routing derives recipient from the server-authoritative pair record. Authenticate gateway-to-router calls. Deduplicate with per-session monotonic sequence IDs; never log or persist message bodies.
4. Leaving ends both users' pair association immediately; delete ephemeral payload buffers and expire orphaned presence with TTL. Explain that delivery to a peer device cannot be remotely erased.
5. Enforce byte-size limits, bounded outbound queues, slow-consumer eviction, rate limits, connection quotas and backpressure. No unbounded fan-out or memory.
6. Secure uploads with size/type validation, expiring private object references, malware/abuse controls and retention policy. Anonymous chat still needs abuse mitigation, even if user-facing reports are omitted.
7. Graceful draining and reconnect resume are explicit; reject or shed excess load rather than crash.

## Deployment stages and hard gates
| Stage | Environment | Gate |
|---|---|---|
| 0 | Windows local / Oracle Always Free private VM | Existing 4/100/256 clients; verify delivery and memory; no public exposure |
| 1 | Private test VM(s) | 1k then 5k clients, 10s interval; collect server and generator metrics |
| 2 | Private multi-gateway prototype | 10k clients, cross-gateway pairing, gateway loss, race/chaos tests |
| 3 | Isolated paid or eligible trial capacity, explicitly approved | 25k, 50k, 100k; distributed generators and network accounting |
| 4 | Production only after security/privacy review | gradual rollout with canary, autoscaling, rollback and cost controls |

Never run unapproved high-load tests against third-party/shared/public endpoints. **Oracle Always Free cannot be assumed to provide sufficient compute or network throughput**; stop before billable resources. Test-generator capacity must be measured separately. A 3-hour 100k scenario is not a free-tier acceptance requirement.

## Implementation milestones
- **M1**: extract `session` state behind interfaces for pair store, presence lease and message router; keep deterministic in-memory implementation and tests.
- **M2**: introduce match epochs, authenticated server-derived routing and idempotent message sequence handling; concurrency and privacy tests.
- **M3**: add a Redis-compatible optional coordination adapter (not required for local free mode), TTL and atomic match operations; fault-injection tests.
- **M4**: introduce multi-gateway membership and routing with reconnect fencing, backpressure and graceful drain.
- **M5**: load generator capable of multiple processes/machines, staged ramps, per-pair delivery proofs, CPU/RSS/network/FD metrics, JSON evidence, automated pass/fail.
- **M6**: TLS/identity, observability, operational playbook, cost model and controlled rollout.

## Cost guardrails
- Free local and Always Free-only private testing is the default. No paid resource creation, billing upgrade, public deployment or destructive change without explicit approval.
- Model monthly egress using actual payload + protocol + TLS overhead, keepalives and reconnection traffic. Budget both message delivery and media uploads.
- Stop tests on predefined CPU, RSS, FD, packet loss, p99 latency and unexpected-cost thresholds.
- Treat infrastructure estimates as hypotheses until real server telemetry proves them.
