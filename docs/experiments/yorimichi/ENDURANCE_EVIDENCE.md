# Three-hour workload — 2026-12-15
Assumption: 50k rooms, 100k users each sends 40 Japanese characters every 10s, 1080 messages/person, 108M total, mean 10k messages/s, raw UTF-8 12.96 GB (not transport). Current server cap 1000/5000 unchanged. 256 MiB logical history budget yields 5368 bytes/room at 100k configured records, 248 accounted bytes per 40 three-byte character message, up to 21 retained messages (~105s for two sends/10s). ACK-protected eviction/backpressure unchanged. New optional room-scoped cursor returns text-only delta if retained sequence contiguous; missing/stale/future cursor, photos or gap => full snapshot. Compact ACK optional; default API backward compatible. Client merges and validates contiguous sequence, clears on room change/gap, retries full; ACK branch preserves pending dirty notifications. No actual browser integration run. 
Exact extracted functions executed in JS runtime; 112 prior checks, 1000 demo cycles, 1000 delivery cycles, 10/10 new delta checks. 1000 rooms x1080 ticks (three virtual hours), separate 50k rooms x6 ticks (one virtual minute). Actual message transitions, no full 108M message execution, no real network, no measured server RSS or real duration. Representative response bytes measured by JSON serialization on first room; baseline uses same new view reconstructed as full history, includes legacy full ACK estimate, excludes request bytes, SSE, TLS and headers; not actual bandwidth measurement. 
Long {
  "rooms": 1000,
  "ticks": 1080,
  "completed": 1080,
  "virtualSeconds": 10800,
  "sent": 2160000,
  "acked": 3240000,
  "checks": 10803081,
  "full": 0,
  "delta": 3240000,
  "peak": 5208000,
  "live": {
    "sessions": 2000,
    "rooms": 1000,
    "photoEncodedBytes": 0,
    "textAccountedBytes": 5208000,
    "textEntries": 21000,
    "textBudgetBytes": 268435456,
    "roomTextBudgetBytes": 5368
  },
  "representativeResponseBytes": 1803910,
  "representativeLegacyResponseBytes": 24817436,
  "reductionPct": 92.73127973413531
}
Peak population {
  "rooms": 50000,
  "ticks": 6,
  "completed": 6,
  "virtualSeconds": 60,
  "sent": 600000,
  "acked": 900000,
  "checks": 3100007,
  "full": 0,
  "delta": 900000,
  "peak": 148800000,
  "live": {
    "sessions": 100000,
    "rooms": 50000,
    "photoEncodedBytes": 0,
    "textAccountedBytes": 148800000,
    "textEntries": 600000,
    "textBudgetBytes": 268435456,
    "roomTextBudgetBytes": 5368
  },
  "representativeResponseBytes": 9898,
  "representativeLegacyResponseBytes": 50712,
  "reductionPct": 80.48193721407162
}
Reproduce: node server.mjs --endurance-test 1000 1080 and --endurance-test 50000 6. Distributed coordination and sustained full 100k real socket test remain pending; no deploy or paid resources.