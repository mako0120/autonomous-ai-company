# Mixed population lifecycle test — 2026-12-15
50,000 simulated people (25,000 rooms), 1,000 sequential workload rounds over 3,600 virtual seconds. Actual in-process application engine, not 50,000 network connections and not one hour wall-clock. 20,000 people retain their initial partners throughout the hour; 40 users churn every 3.6 virtual seconds, 160 additional users per round change partners, and remaining rooms send rotating messages. At each round end all 50,000 users remain active and 25,000 unique room count; transient rooms close/reform. All users send initial text. 36-second keepalive schedule below 45-second session TTL. Synthetic photo data tests storage/cleanup, not valid image decoding. 
Before fix: {"old":"race-4","next":"race-5","lateError":null,"newRoomSurvives":false}. Old scoped exit was ignored by server; delayed request killed new room. After fix: {"old":"race-4","next":"race-5","lateError":"STALE_ROOM","newRoomSurvives":true}. Scoped matched-room exit now rejects mismatch when another room or queue is active; already idle retry returns current idle view. Client captures room scope before clearing UI and retains it on uncertain retry. Unscoped legacy exits remain for waiting/idle and existing tests; full API replay hardening still needed. 
Executed exact modified function bodies in JS runtime; result: {
  "rounds": 1000,
  "completed": 1000,
  "virtualSeconds": 3600,
  "checks": 1951224,
  "peakSessions": 50000,
  "peakRooms": 25000,
  "longSessionUsers": 20000,
  "fastUsers": 40,
  "heartbeats": 5000000,
  "sent": 1147220,
  "roomsCreated": 125000,
  "roomsClosed": 100000,
  "staleExitDenied": 100000,
  "staleSendDenied": 100000,
  "photoCycles": 1000,
  "liveAtHour": {
    "sessions": 50000,
    "rooms": 25000,
    "photoEncodedBytes": 0
  },
  "indexAtHour": {
    "expiryProbes": 7127221,
    "expired": 0,
    "bucketVisits": 125000,
    "candidateVisits": 125000,
    "blockCleanupVisits": 0,
    "expiryEntries": 50000,
    "waitingBuckets": 0,
    "waitingEntries": 0
  },
  "final": {
    "sessions": 0,
    "rooms": 0,
    "photoEncodedBytes": 0
  }
}
Existing regressions 112/112 plus 1000/1000 previous synthetic demo cycles rerun. Inline client JS syntax parsed, no HTTP/browser test of new change. Reproduce `node docs/experiments/yorimichi/server.mjs --mixed-test`. Current actual server default 1000, max explicit 5000, unchanged. Single-process simulated workload does not establish network capacity, latency, CPU/memory use, distributed consistency, real reconnect storms or long-running stability. Per-room 200 entries still means as many as 5 million entries across 25k rooms; global 8 MiB encoded photo cap and per-room caps unchanged. Need global text-memory budget, distributed room ownership/fencing and full sustained real load before 50k launch. No additional fees or deployment.