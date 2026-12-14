# Загрузка бэкенда с Windows на VPS и первичная установка.
# Запуск из PowerShell (нужен OpenSSH-клиент Windows):
#   powershell -ExecutionPolicy Bypass -File deploy/upload.ps1 root@203.0.113.10
param(
  [Parameter(Mandatory = $true)][string]$Target,   # root@IP
  [int]$Port = 22,
  [string]$RemoteDir = "/opt/synapse"
)
$ErrorActionPreference = "Stop"

$repo = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$parent = Split-Path -Parent $repo
$name = Split-Path -Leaf $repo
$tar = Join-Path $env:TEMP "synapse-backend.tar.gz"

Write-Host ">>> Паковка $repo ..."
if (Test-Path $tar) { Remove-Item $tar -Force }
& tar.exe -czf $tar -C $parent `
  --exclude="$name/.git" `
  --exclude="$name/__pycache__" `
  --exclude="$name/.pytest_cache" `
  --exclude="$name/.venv" `
  --exclude="$name/.qrvenv" `
  --exclude="*.pyc" `
  $name
if ($LASTEXITCODE -ne 0) { throw "tar failed" }

Write-Host ">>> Загрузка на ${Target}:${RemoteDir} ..."
& scp.exe -P $Port $tar "${Target}:/tmp/synapse-backend.tar.gz"
if ($LASTEXITCODE -ne 0) { throw "scp failed" }

Write-Host ">>> Распаковка и запуск на сервере ..."
& ssh.exe -p $Port $Target "mkdir -p $RemoteDir && tar -xzf /tmp/synapse-backend.tar.gz -C $RemoteDir --strip-components=1 && rm -f /tmp/synapse-backend.tar.gz && cd $RemoteDir && bash deploy/bootstrap.sh"
if ($LASTEXITCODE -ne 0) { throw "remote bootstrap failed" }
Remove-Item $tar -Force -ErrorAction SilentlyContinue
Write-Host ">>> Готово."
