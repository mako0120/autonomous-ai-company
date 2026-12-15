# Global history budget — 2026-12-15
## Implemented
Text history uses a conservative logical accounting weight of 128 bytes per entry plus max(UTF-8 byte length, UTF-16 bytes). This is a budget model, NOT process heap/RSS, no measured allocation claim. Total 256 MiB logical cap; each room gets min(64 KiB, floor(256 MiB / floor(configuredSessionLimit/2))). Maximum 200 entries including photos; if the next text exceeds room quota or entry cap, evict oldest entries of THAT room only, release both text/photo accounting as applicable. Check aggregate before mutation; reject impossible excess explicitly as TEXT_CAPACITY (429), never trim another room. No total send count or duration limit; newest valid 500-code-point message fits for up to 100k configured synthetic sessions. UI explains that old messages may disappear before 200 entries. Photo encoded-byte cap 8 MiB remains separate. Room close/expiry releases text and photo accounting; photo revocation leaves text. Not durable message delivery: very fast churn can evict unread content, no ack/delta protocol yet. Share snapshots, user records, blocks, transient JSON, socket buffers, runtime objects and GC are NOT covered by this accounting budget.
## Executed evidence
Exact modified pure functions executed in JS runtime (not a Node CLI/network/browser run) with 100,000 synthetic session records, 50,000 two-person rooms, every room filled with two max-length astral strings and one 480-character string; then all rooms accept another long message with oldest evicted. 1000 distinct four-person churn rounds, 2000 rooms replaced, stale exits/sends rejected, unrelated room unchanged, total accounting reconciles after each. 1000 rolling long-text sends at small per-room budget; photo revocation/double close and mass expiry verified. Wall time 17783 ms in test runtime; not a latency or throughput benchmark.
{
  "count": 100000,
  "rooms": 50000,
  "rounds": 1000,
  "completed": 1000,
  "checks": 314010,
  "sent": 204000,
  "saturated": {
    "sessions": 100000,
    "rooms": 50000,
    "photoEncodedBytes": 0,
    "textAccountedBytes": 267200000,
    "textEntries": 150000,
    "textBudgetBytes": 268435456,
    "roomTextBudgetBytes": 5368
  },
  "finalLive": {
    "sessions": 100000,
    "rooms": 50000,
    "photoEncodedBytes": 0,
    "textAccountedBytes": 265024000,
    "textEntries": 148000,
    "textBudgetBytes": 268435456,
    "roomTextBudgetBytes": 5368
  },
  "expired": {
    "sessions": 0,
    "rooms": 0,
    "photoEncodedBytes": 0,
    "textAccountedBytes": 0,
    "textEntries": 0,
    "textBudgetBytes": 268435456,
    "roomTextBudgetBytes": 5368
  },
  "rollingAccepted": 1000
}
Prior 112/112 engine/media/long chat/share/notification/capacity checks and 1000/1000 internal demo cycles passed. Inline browser JS syntax parsed. Current actual loopback capacity remains default 1000 / explicit 5000. No 100k concurrent sockets, real full app HTTP, browser, sustained workload, distributed coordination or measured RSS in this cycle. No spending or deployment. Reproduce: node docs/experiments/yorimichi/server.mjs --memory-test.
## Next
Actual bounded delta delivery/ack, room owner fencing, shard admission, fault injection, reconnect tests, OS/RSS measurement and sustained end-to-end load. Public launch safety gates remain.
