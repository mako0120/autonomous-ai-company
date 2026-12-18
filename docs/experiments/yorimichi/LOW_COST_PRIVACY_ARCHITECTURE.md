# YORIMICHI low-cost, privacy-preserving data plane

**Decision:** keep text on a bounded Go/Centrifuge relay, not direct P2P. Direct WebRTC peers may reveal IP addresses; TURN-only WebRTC is a relay and does not eliminate operator costs. Photo transfer can be direct **client-to-object-storage**, but storage and egress are still billed by the provider if free allowances are exceeded.

## Implementation sequence
1. Retain loopback-only transport and 5k connection guard until real evidence; do not expose experimental server.
2. Use `planTraffic` to budget messages, peer deliveries, burst load and application payload. This is an estimator, not a benchmark. Example: 100k users, 10s interval, 3h, 160 bytes per delivered payload => 108m sends, 108m peer deliveries, 17.28 GB application payload delivered. Actual network traffic is higher due to envelopes, TLS, heartbeat, retries and metadata.
3. Server-authoritative pair membership; opaque session IDs; stale epoch fencing; bounded per-connection write buffers; per-user rate limits; 40-character UX limit with independent UTF-8 byte cap. Avoid logging message bodies.
4. Photo uploads: short-lived server-signed upload capability restricted to owner, content type, byte limit and key prefix; client uploads directly to private object storage; peer downloads using short-lived authorized URL; revoke/delete object at leave or expiry. Do not use public bucket URLs. Reject executable content, strip metadata when feasible, and apply abuse/malware controls.
5. Record delivered-to-peer evidence, p95/p99 latency, active sockets, CPU/RSS/FD, bytes transferred, rejected sends, cleanup lag and monthly projected egress. Keep no message content in telemetry.
6. No paid cloud provisioning or public deployment without explicit approval. Free allowances are not guaranteed 100k capacity.

## Cost reduction priority
- Text first; avoid sending polling responses when nothing changed. Hints should contain no payload.
- Cap media size and TTL. Avoid redundant uploads/downloads and public caching of private images.
- Use one authoritative pair record instead of per-message DB writes.
- Rate-limit connection churn and retries with jitter; overload-shed instead of unbounded queues.
- Optimize only after measuring real bytes, memory, latency and correctness.

**Not implemented by this change:** direct uploads, distributed routing, public TLS/abuse controls or 100k real-socket test.
