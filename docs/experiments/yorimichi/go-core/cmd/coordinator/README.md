# YORIMICHI private coordinator (local-only)

Run from `docs/experiments/yorimichi/go-core`:

```powershell
$env:YORIMICHI_COORDINATOR_ADMIN_KEY = "<random-strong-secret-at-least-16-bytes>"
$env:YORIMICHI_GATEWAY_KEYS = "gw-a=<unique-strong-secret>,gw-b=<another-unique-strong-secret>"
go test -race ./routing ./cmd/coordinator
go run ./cmd/coordinator
```

The coordinator listens only on `127.0.0.1:8797` by default. Override `YORIMICHI_COORDINATOR_ADDR` only with an IP loopback address. Never bind to a public interface. No TLS is provided by this prototype. Gateway keys and the admin key are supplied through environment variables; do not commit actual secrets.

The coordinator retains matches and messages only in RAM. It has no durable state, multi-process synchronization, automatic matching scheduler, or live Centrifuge integration. Stopping the process loses all active pairs and queued messages. HTTP endpoints are intended for trusted local testing only. Do not deploy to production.
