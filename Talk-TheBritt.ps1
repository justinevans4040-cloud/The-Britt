#Requires -Version 5.1
param([string]$Message)
& (Join-Path $PSScriptRoot 'Launch-TheBritt-Backend.ps1') | Out-Null
if ($Message) {
  $body = @{ prompt = $Message; autoExecute = $true; role = 'chat' } | ConvertTo-Json
  $r = Invoke-RestMethod -Uri 'http://127.0.0.1:8788/chat' -Method POST -Body $body -ContentType 'application/json' -TimeoutSec 120
  Write-Host $r.assistant
  exit 0
}
Start-Process (Join-Path $PSScriptRoot 'Talk-TheBritt.html')
