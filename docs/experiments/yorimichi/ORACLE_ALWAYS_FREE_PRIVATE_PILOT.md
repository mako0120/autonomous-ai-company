# Oracle Cloud Always Free: YORIMICHI private pilot

Status: **instructions only; not deployed, not load-tested**. This adapter is a **local-only research server**, not a public chat service. Do not expose TCP 8796 to the Internet.

## Before creating a VM
1. In the official Oracle Cloud console, confirm the selected compute shape is explicitly labeled **Always Free eligible** and check the account's free usage, quota and payment terms. Do not select a paid shape or enable paid upgrade.
2. Choose Ubuntu on an Always Free eligible Ampere A1 VM **only if available**. Availability is not guaranteed. Start with the smallest viable allocation; do not assume 10k users fit.
3. Add **only your own public IP** as the source for inbound SSH TCP/22. Do not open TCP/8796 or a public WebSocket endpoint. Use SSH keys, never a password in the repo.
4. Disable unattended billing/upgrade paths if offered; configure account-level budgets/alerts. Alerts are not a hard spend cap. Stop if the console does not clearly indicate free eligibility.

## Prepare the private VM (manual; no remote script execution)
Install the Go toolchain compatible with `go.mod` (Go 1.27+) from the official source, and Git. Verify their versions and the official download checksums. Node 22+ is needed **only on the load-generator machine**.

On the VM, clone a pinned branch/commit of the repository (do not run unreviewed code as root):
```sh
git clone https://github.com/mako0120/autonomous-ai-company.git
cd autonomous-ai-company
git fetch origin chatgpt/yorimichi-reference
git checkout chatgpt/yorimichi-reference
cd docs/experiments/yorimichi/go-transport
go mod tidy
go mod verify
go test -count=1 ./...
go build -o ./yorimichi-local .
YORIMICHI_CAPACITY=256 ./yorimichi-local
```
The adapter **binds only 127.0.0.1:8796** and checks the HTTP Host and WebSocket Origin. This is intentional. Do not change the bind address or Host checks for an Internet-facing trial. The repository may not contain a `go.sum`; `go mod tidy` downloads dependencies and should be run in a disposable checkout, ideally after review. The process is foreground; use a separate SSH session for the tunnel.

## Test remotely over an encrypted SSH tunnel
On your Windows machine, where local port 8796 must be free:
```powershell
ssh -N -L 127.0.0.1:8796:127.0.0.1:8796 ubuntu@<VM_PUBLIC_IP>
```
Use the correct VM login username and your private key. In a second PowerShell window:
```powershell
curl.exe --fail http://127.0.0.1:8796/health
cd <YOUR_REPOSITORY>\docs\experiments\yorimichi\go-transport
node test-websocket.mjs
$env:YORIMICHI_LOAD_CLIENTS='4'
$env:YORIMICHI_LOAD_ROUNDS='1'
node test-ws-load.mjs
```
The load harness runs **one full 10-second round** and checks message read/ack. Capture the `YORIMICHI_WS_LOAD_EVIDENCE` output, process CPU/RSS and VM metrics. Do not run `run-local-check.ps1` through this tunnel: that script intentionally starts a separate local server and requires the port free.

## Scaling gates
- Begin with 4, then 100, 256 **only after each stage passes**. Set `YORIMICHI_CAPACITY` to match the target and restart the private VM server.
- Current server admission hard limit: **5,000** concurrent sockets; current load harness hard limit: **5,000**. **10,000 real concurrent sockets are NOT supported or verified.**
- A single SSH tunnel may become the bottleneck and cannot validate a production-like 10k topology. Later, create a dedicated private load environment with explicit rate, bandwidth and cost caps and independently verify network and server capacity.
- 3-hour soak: at 10-second intervals, 1,080 rounds, with memory growth, disconnects, delivery, and tail latencies measured. Never call the result a pass without actual logs.
- Do not publish this experimental server. Before public access, implement TLS, authentication/abuse controls, privacy protections, observability, capacity shedding, and deployment rollback.

## Teardown
Stop the VM process, close the SSH tunnel, and stop/delete any unused cloud resources using the Oracle console after checking whether deletion is desired. Record instance shape, region, usage and any charges. No resource is created by this document.
