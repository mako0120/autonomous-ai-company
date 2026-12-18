# Windows PowerShell 5.1+. Local-only test; no installation or deployment.
param([ValidateRange(0,5000)][int]$LoadClients = 0, [ValidateRange(1,1080)][int]$LoadRounds = 6, [switch]$TestRace)
$ErrorActionPreference = 'Stop'
if ($LoadClients -ne 0 -and ($LoadClients -lt 4 -or ($LoadClients % 2) -ne 0)) { throw 'LoadClients must be an even integer from 4 to 5000, or 0 to skip' }
function Invoke-Checked([string]$Program, [string[]]$Arguments) {
    & $Program @Arguments
    if ($LASTEXITCODE -ne 0) { throw "$Program exited with code $LASTEXITCODE" }
}
$proc = $null
$logs = Join-Path ([IO.Path]::GetTempPath()) ('yorimichi-check-' + [Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $logs | Out-Null
$originalPath = $env:Path
$oldCapacity = $env:YORIMICHI_CAPACITY
$oldClients = $env:YORIMICHI_LOAD_CLIENTS
$oldRounds = $env:YORIMICHI_LOAD_ROUNDS
Push-Location $PSScriptRoot
try {
    if (!(Get-Command go -ErrorAction SilentlyContinue)) {
        $env:Path = "$env:LOCALAPPDATA\GoSDK-1.27.5\go\bin;$env:Path"
    }
    Invoke-Checked go @('version')
    Invoke-Checked node @('--version')
    if ([int]((& node -p 'process.versions.node.split(".")[0]')) -lt 22) { throw 'Node.js 22+ required' }
    $probe = New-Object System.Net.Sockets.TcpClient
    try {
        $occupied = $false
        try { $probe.Connect('127.0.0.1', 8796); $occupied = $true } catch [System.Net.Sockets.SocketException] {}
        if ($occupied) { throw 'Port 8796 already in use; no existing process was stopped' }
    } finally { $probe.Dispose() }
    Push-Location (Join-Path $PSScriptRoot '..\go-core')
    try { Invoke-Checked go @('test','-count=1','./...') } finally { Pop-Location }
    Invoke-Checked node @('test-chat-client.mjs')
    Invoke-Checked node @('test-ws-load-plan.mjs')
    Invoke-Checked node @('--test','test-ws-load-metrics.test.mjs')
    Invoke-Checked node @('--test','latency-histogram.test.mjs')
    Invoke-Checked node @('--test','load-evidence-gate.test.mjs')
    Invoke-Checked node @('--test','..\\burst-admission.test.mjs')
    # Fresh checkouts may lack go.sum. Resolve dependencies in a disposable copy,
    # never in the source tree. Preserve the sibling replace ../go-core layout.
    $workspace = Join-Path $logs 'workspace'
    New-Item -ItemType Directory -Path $workspace | Out-Null
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot '..\go-core') -Destination (Join-Path $workspace 'go-core') -Recurse -Force
    Copy-Item -LiteralPath $PSScriptRoot -Destination (Join-Path $workspace 'go-transport') -Recurse -Force
    Push-Location (Join-Path $workspace 'go-transport')
    try {
        Invoke-Checked go @('mod','tidy')
        Invoke-Checked go @('mod','verify')
        Invoke-Checked go @('test','-mod=readonly','-count=1','./...')
    if ($TestRace) {
        # On Windows, Go's race detector needs a working C toolchain (CGO).
        if (!(Get-Command gcc -ErrorAction SilentlyContinue)) { throw 'Race test requires gcc on PATH; install a compatible C toolchain or rerun without -TestRace' }
        Invoke-Checked go @('test','-race','-mod=readonly','-count=1','./...')
    } else {
        Write-Output 'YORIMICHI_RACE_TEST_NOT_RUN (use -TestRace with gcc on PATH)'
    }
        $exe = Join-Path $logs 'yorimichi-local.exe'
        Invoke-Checked go @('build','-mod=readonly','-o',$exe,'.')
    } finally { Pop-Location }
    $env:YORIMICHI_CAPACITY = [string][Math]::Max(256,$LoadClients)
    $proc = Start-Process -FilePath $exe -PassThru -RedirectStandardOutput (Join-Path $logs 'stdout.log') -RedirectStandardError (Join-Path $logs 'stderr.log')
    $ready = $false
    for ($i = 0; $i -lt 60; $i++) {
        $proc.Refresh()
        if ($proc.HasExited) { throw 'Local server exited during startup' }
        try {
            $r = Invoke-WebRequest -UseBasicParsing -Uri 'http://127.0.0.1:8796/health' -TimeoutSec 1
            if ($r.StatusCode -eq 200 -and $r.Content -eq 'yorimichi-local-v1') { $ready = $true; break }
        } catch {}
        Start-Sleep -Milliseconds 200
    }
    if (!$ready) { throw 'Local server health check failed' }
    Invoke-Checked node @('test-websocket.mjs')
    if ($LoadClients -gt 0) {
        $env:YORIMICHI_LOAD_CLIENTS = [string]$LoadClients
        $env:YORIMICHI_LOAD_ROUNDS = [string]$LoadRounds
        Invoke-Checked node @('test-ws-load.mjs')
    }
    Write-Output 'YORIMICHI_LOCAL_CHECK_PASS'
} finally {
    if ($null -ne $proc) {
        $proc.Refresh()
        if (!$proc.HasExited) { $proc.Kill(); $proc.WaitForExit() }
        $proc.Dispose()
    }
    $env:Path = $originalPath
    $env:YORIMICHI_CAPACITY = $oldCapacity
    $env:YORIMICHI_LOAD_CLIENTS = $oldClients
    $env:YORIMICHI_LOAD_ROUNDS = $oldRounds
    Pop-Location
    Write-Output "Local test logs: $logs"
}
