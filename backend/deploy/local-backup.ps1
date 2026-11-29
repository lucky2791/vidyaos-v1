# Backup of the local VidyaOS database (see start-local.ps1, which runs this at every start
# and then once a day).
#
#   powershell -ExecutionPolicy Bypass -File .\backend\deploy\local-backup.ps1
#
# Files go to ..\vidyaos-backups next to the project. The newest $Keep are kept.
# Copy that folder to another disk or computer: a backup on the same disk does not survive a disk failure.
param(
    [string]$Dir = (Join-Path (Split-Path (Split-Path (Split-Path $PSScriptRoot -Parent) -Parent) -Parent) 'vidyaos-backups'),
    [int]$Port = 55433,
    [string]$Database = 'vidyaos',
    [int]$Keep = 14,
    [int]$EveryHours = 0  # 0 = once; otherwise keep running and back up at this interval
)
$ErrorActionPreference = 'Stop'
$bin = 'C:\Program Files\PostgreSQL\18\bin'

function Save-Backup {
    New-Item -ItemType Directory -Force $Dir | Out-Null
    $file = Join-Path $Dir ("vidyaos-{0}.dump" -f (Get-Date -Format 'yyyyMMdd-HHmmss'))
    # Written under another name first, so a half-written file never looks like a backup.
    & "$bin\pg_dump.exe" -h 127.0.0.1 -p $Port -U owner -Fc -f "$file.part" $Database
    if ($LASTEXITCODE -ne 0) { Remove-Item "$file.part" -ErrorAction SilentlyContinue; throw 'Backup failed.' }
    Move-Item "$file.part" $file -Force
    Get-ChildItem $Dir -Filter 'vidyaos-*.dump' | Sort-Object Name -Descending | Select-Object -Skip $Keep | Remove-Item -Force
    Write-Host "Backup saved: $file"
}

if ($EveryHours -le 0) { Save-Backup; return }
while ($true) {
    Start-Sleep -Seconds ($EveryHours * 3600)
    try { Save-Backup } catch { Write-Warning $_ }
}
