# Puts a backup back into the local database. Everything now in that database is replaced.
# Stop the app first (Ctrl+C in its window).
#
#   powershell -ExecutionPolicy Bypass -File .\backend\deploy\local-restore.ps1 -File ..\vidyaos-backups\vidyaos-....dump -Yes
#
# A backup of the current data is taken before anything is replaced.
param(
    [Parameter(Mandatory)][string]$File,
    [int]$Port = 55433,
    [string]$Database = 'vidyaos',
    [switch]$Yes
)
$ErrorActionPreference = 'Stop'
$bin = 'C:\Program Files\PostgreSQL\18\bin'

if (-not (Test-Path $File)) { throw "No such file: $File" }
if (-not $Yes) { throw "This replaces everything in the '$Database' database. Run again with -Yes to continue." }
if (Get-NetTCPConnection -State Listen -LocalPort 4000 -ErrorAction SilentlyContinue) { throw 'The app is running. Stop it first.' }
& "$bin\pg_isready.exe" -h 127.0.0.1 -p $Port -q
if ($LASTEXITCODE -ne 0) { throw 'The local database is not running. Start the app once, stop it, then restore.' }
& "$bin\pg_restore.exe" --list $File | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'This file is not a readable backup.' }

$exists = & "$bin\psql.exe" -h 127.0.0.1 -p $Port -U owner -d postgres -tAc "select 1 from pg_database where datname='$Database'"
if ($exists -eq '1') {
    & (Join-Path $PSScriptRoot 'local-backup.ps1') -Port $Port -Database $Database -Keep 100
    & "$bin\dropdb.exe" -h 127.0.0.1 -p $Port -U owner --force $Database
    if ($LASTEXITCODE -ne 0) { throw 'Could not remove the old database.' }
}
& "$bin\createdb.exe" -h 127.0.0.1 -p $Port -U owner $Database
& "$bin\pg_restore.exe" -h 127.0.0.1 -p $Port -U owner -d $Database --exit-on-error $File
if ($LASTEXITCODE -ne 0) { throw 'Restore failed. The backup taken just before it is in the backup folder.' }
Write-Host "Restored $File into $Database."
