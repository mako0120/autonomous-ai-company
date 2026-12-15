# Windows PowerShell 5.1+. Local-only test; no installation or deployment.
$ErrorActionPreference = 'Stop'
function Invoke-Checked([string]$Program, [string[]]$Arguments) {
    & $Program @Arguments
    if ($LASTEXITCODE -ne 0) { throw "$Program exited with code $LASTEXITCODE" }
}
$proc = $null
$logs = Join-Path ([IO.Path]::GetTempPath()) ('yorimichi-check-' + [Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $logs | Out-Null
$originalPath = $env:Path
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
    Invoke-Checked go @('mod','tidy')
    Invoke-Checked go @('mod','verify')
    Invoke-Checked go @('test','-count=1','./...')
    $exe = Join-Path $logs 'yorimichi-local.exe'
    Invoke-Checked go @('build','-o',$exe,'.')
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
    Write-Output 'YORIMICHI_LOCAL_CHECK_PASS'
} finally {
    if ($null -ne $proc) {
        $proc.Refresh()
        if (!$proc.HasExited) { $proc.Kill(); $proc.WaitForExit() }
        $proc.Dispose()
    }
    $env:Path = $originalPath
    Pop-Location
    Write-Output "Local test logs: $logs"
}
