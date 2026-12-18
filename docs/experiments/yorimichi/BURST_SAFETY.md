# YORIMICHI — simultaneous-send safety review

Research only. Baseline: 100,000 users, 50,000 rooms, each sends 40 characters every 10 seconds for three hours (108 million authored messages). Uniform 100-microsecond staggering is **not** a safety assumption: all 100,000 users may send in the same instant.

## Required stress scenarios
1. Perfectly staggered, random jitter, 10%/50%/100% synchronized sends and repeated 100% synchronization every 10 seconds.
2. 2x, 3x and 10x retries after lost ACKs; idempotent message IDs, bounded retry with jitter, no duplicate peer delivery.
3. Reconnect storms after network outage, node restart or device resume; connection admission and backoff.
4. Slow consumers, full write buffers, pending RPC growth, CPU starvation, file-descriptor exhaustion, OOM, TLS handshake load.
5. Peer exit/rematch while send is in flight; stale scope must never deliver to the new room.
6. Uneven room hotspots, bot floods, malicious frames, large payloads and photo traffic (separate from 40-character text).
7. Multi-node partition, duplicate room ownership, node loss and rebalancing; routing/fencing and replay safety.
8. Three-hour sustained load with a burst every round, not only a one-off burst; verify queue depth never grows indefinitely.

## Admission model and gates
The offline `burst-envelope.mjs` computes a **conservative all-at-once queue model**, not a network benchmark. At a hypothetical 10,000 processed events/s, 100,000 simultaneous events take 10 seconds to drain with no other work. With 20,000 queue slots and a 2-second maximum wait, 20,000 can be admitted and 80,000 must be rejected or explicitly deferred. To finish 100,000 events in one second requires at least 100,000 event operations/s, excluding reads, ACKs, TLS and fanout.

Release must require measured per-node CPU/RSS/FD, connection counts, ingress, accepted, delivered, ACKed, duplicates, drops, p50/p95/p99 latency, queue depth/oldest age, backpressure, retry rate and egress. Set explicit SLOs before testing. Enforce per-user and global limits, bounded queues and buffers, message TTL, idempotency, fair scheduling, and controlled retry-after. No successful-send UI status before the documented acceptance/delivery stage.

No production, public load testing, paid infrastructure, or claim of 100k real sockets is authorized by this document. Public anonymous photo chat additionally requires abuse reporting/blocking, age safeguards, retention and incident response.

Offline test: `node --test docs/experiments/yorimichi/burst-envelope.test.mjs`. Actual 100k socket capacity remains unverified.
