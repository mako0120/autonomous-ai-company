# YORIMICHI bounded burst admission model (2026-12-18)

This is a **deterministic mathematical simulator**, not the Go server's admission controller and not a real WebSocket benchmark. It models a single FIFO work processor with fixed service rate and a finite queue. All arrivals are in **milliseconds**, sorted ascending. `maxWaitMs` is the **predicted time until service completion**, not a network timeout. Accepted operations are not necessarily delivered to a recipient.

## Reproduce

```sh
node --test docs/experiments/yorimichi/burst-admission.test.mjs
```

Default hypothetical assumptions: 10,000 completed operations/sec, 20,000 pending-operation capacity, 2,000 ms completion deadline. They are **not measured capacity** and must not be used as production configuration without real tests.

- 100,000 sends at t=0: 20,000 admitted, 80,000 rejected for queue capacity; the final admitted operation completes at t=2s.
- 100,000 sends 0.1ms apart (100 microseconds): all admitted in the idealized model because the incoming rate matches the assumed service rate.
- 100,000 users sending one message every 10 seconds for 3 hours implies 108,000,000 authored messages. Real workloads additionally include recipient delivery, reads, ACKs, connection overhead, reconnects, retries, photos, uneven arrivals, and failures.

The model intentionally makes **no** claims about 100,000 simultaneous live sockets, actual 10,000 ops/sec service throughput, end-to-end message delivery, memory, CPU, or latency. Queue admission rejection is an overload protection mechanism, not a message-delivery success. A production server must implement equivalent bounded admission and load shedding separately, with fairness, idempotency, retry budgets, cancellation, and observability.

Next proof gates: real 256/1,000/5,000-socket tests on authorized local or isolated infrastructure; capture send/read/ack latency and rejection counters; test coordinated bursts and reconnect storms. Higher-scale distributed tests require explicit resource approval.

## Reproducible execution evidence — 2026-12-18

Executed with Node.js v22.16.0 in an isolated local container, using the same simulator and test logic as this PR. Command: `node --test burst-admission.test.mjs`. **7 tests passed, 0 failed** (TAP duration approximately 391 ms). This is local mathematical-model testing, not GitHub Actions CI, Go server testing, or a real socket benchmark.

Additional scenario outputs from the local model:

| Arrival pattern | Admitted | Rejected by capacity | Rejected by deadline |
|---|---:|---:|---:|
| 100,000 at t=0, default settings | 20,000 | 80,000 | 0 |
| 100,000 spaced 0.1 ms, default settings | 100,000 | 0 | 0 |
| 100,000 at t=0, 500 ms deadline | 5,000 | 0 | 95,000 |
| 100,000 arrivals in 100 ms (1,000 per ms) | 20,990 | 79,010 | 0 |

No real WebSocket connection, live throughput, delivery, or end-to-end latency was measured by these tests.
