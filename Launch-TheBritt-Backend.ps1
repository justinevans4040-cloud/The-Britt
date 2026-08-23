#Requires -Version 5.1
# The Brit 4.0 — headless backend for Solar Command repair (port 8788, not Call Coach 18787/8787).
$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
$Backend = Join-Path $Root 'app\backend'
$Port = 8788
$PidFile = Join-Path $Root 'data\backend.pid'
$LogFile = Join-Path $Root 'logs\backend.log'

New-Item -ItemType Directory -Force -Path (Join-Path $Root 'data'), (Join-Path $Root 'logs'), (Join-Path $Root 'workspace') | Out-Null

function Test-BrittPort {
  try {
    $r = Invoke-WebRequest -Uri "http://127.0.0.1:$Port/health" -UseBasicParsing -TimeoutSec 2
    return ($r.StatusCode -eq 200)
  } catch { return $false }
}

if (Test-BrittPort) {
  Write-Host "[The Brit] Backend already online on port $Port"
  exit 0
}

if (Test-Path $PidFile) {
  try {
    $old = [int](Get-Content $PidFile -Raw)
    if ($old -gt 0) { Stop-Process -Id $old -Force -ErrorAction SilentlyContinue }
  } catch {}
  Remove-Item $PidFile -Force -ErrorAction SilentlyContinue
}

$env:THE_BRITT_HOME = $Root
$env:THE_BRITT_PORT = "$Port"
$env:THE_BRITT_WORKSPACE = Join-Path $Root 'workspace'
$env:OLLAMA_BASE_URL = 'http://127.0.0.1:11434'

$node = Join-Path $env:ProgramFiles 'nodejs\node.exe'
if (-not (Test-Path $node)) { $node = 'node' }

$errLog = Join-Path $Root 'logs\backend.err.log'
$proc = Start-Process -FilePath $node -ArgumentList @('src/server.js') -WorkingDirectory $Backend `
  -WindowStyle Hidden -RedirectStandardOutput $LogFile -RedirectStandardError $errLog -PassThru
$proc.Id | Set-Content -LiteralPath $PidFile -Encoding ASCII

for ($i = 1; $i -le 30; $i++) {
  if (Test-BrittPort) {
    Write-Host "[The Brit] Backend ONLINE http://127.0.0.1:$Port/ (pid=$($proc.Id))"
    exit 0
  }
  Start-Sleep -Seconds 1
}
throw "The Brit backend failed to start - see $LogFile"
