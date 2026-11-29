# One command that checks everything before code is shared or released:
#   powershell -ExecutionPolicy Bypass -File .\backend\check.ps1           lint, types, API tests, builds
#   powershell -ExecutionPolicy Bypass -File .\backend\check.ps1 -Browser  also the browser tests (about 10 minutes)
#
# The tests ERASE their database. This script only ever uses a database on this computer:
# set DATABASE_URL / DATABASE_URL_APP to a local one first (backend\.env is not used).
param([switch]$Browser)
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot -Parent)

foreach ($name in 'DATABASE_URL', 'DATABASE_URL_APP') {
    $value = [Environment]::GetEnvironmentVariable($name)
    if (-not $value) { throw "$name is not set. Point it at a database on this computer." }
    if (([Uri]$value).Host -notin 'localhost', '127.0.0.1') { throw "$name is not on this computer. Tests erase their database." }
}

function Step($title, $folder, $command) {
    Write-Host "== $title" -ForegroundColor Cyan
    Push-Location $folder
    try { & cmd.exe /c $command; if ($LASTEXITCODE -ne 0) { throw "$title failed." } }
    finally { Pop-Location }
}

Step 'Lint (backend)' backend 'npm run lint'
Step 'Lint (front ends)' frontend 'npm run lint'
Step 'Types (backend)' backend 'npm run typecheck'
Step 'Types (front ends)' frontend 'npm run typecheck'
Step 'API tests' backend 'npm test'
Step 'Build (backend)' backend 'npm run build'
Step 'Build (front ends)' frontend 'npm run build'
if ($Browser) { Step 'Browser tests' frontend 'npm run test:e2e' }
Write-Host 'All checks passed.' -ForegroundColor Green
