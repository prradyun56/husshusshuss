# Starts everything BuckMe needs on this laptop: Docker + Postgres, the agent, the backend and the ngrok tunnel.
# Double-click start-all.cmd, or run: powershell -ExecutionPolicy Bypass -File scripts\start-all.ps1
# Each service runs in its own minimized window; close a window to stop that service.
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$env:Path = [Environment]::GetEnvironmentVariable('Path','Machine') + ';' + [Environment]::GetEnvironmentVariable('Path','User')

function Test-Port($port) {
    return [bool](Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue)
}

function Start-Window($title, $command) {
    Start-Process powershell -WindowStyle Minimized -ArgumentList @(
        "-NoExit", "-NoProfile", "-Command",
        "`$host.UI.RawUI.WindowTitle = 'BuckMe: $title'; `$env:Path = [Environment]::GetEnvironmentVariable('Path','Machine') + ';' + [Environment]::GetEnvironmentVariable('Path','User'); $command"
    ) | Out-Null
}

Write-Host "1/4 Docker and the database..."
docker info *> $null
if ($LASTEXITCODE -ne 0) {
    Start-Process "C:\Program Files\Docker\Docker\Docker Desktop.exe"
    for ($i = 0; $i -lt 60; $i++) {
        Start-Sleep 5
        docker info *> $null
        if ($LASTEXITCODE -eq 0) { break }
    }
    if ($LASTEXITCODE -ne 0) { throw "Docker Desktop did not start. Open it by hand and run this again." }
}
docker compose -f (Join-Path $root "docker-compose.yml") up -d postgres | Out-Null

Write-Host "2/4 Agent..."
if (Test-Port 8000) { Write-Host "    already running" }
else { Start-Window "agent" "cd '$root\agent'; .\.venv\Scripts\python -m uvicorn buckme.app:app --port 8000" }

Write-Host "3/4 Backend..."
if (Test-Port 8080) { Write-Host "    already running" }
else { Start-Window "backend" "& '$root\scripts\run-backend.ps1'" }

Write-Host "4/4 ngrok tunnel for the phone..."
if (Get-Process ngrok -ErrorAction SilentlyContinue) { Write-Host "    already running" }
else { Start-Window "ngrok" "ngrok http 8081" }

for ($i = 0; $i -lt 60; $i++) {
    try { Invoke-WebRequest -UseBasicParsing http://127.0.0.1:8080/healthz -TimeoutSec 3 | Out-Null; break } catch { Start-Sleep 2 }
}
if (Test-Port 8080) { Write-Host "`nBuckMe is running. Your phone app can connect again." -ForegroundColor Green }
else { Write-Host "`nThe backend did not come up. Open the 'BuckMe: backend' window to see why." -ForegroundColor Red }
