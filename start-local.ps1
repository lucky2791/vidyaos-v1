# Runs VidyaOS on this computer with its own local database. The .env file and the
# remote database are not touched: the variables set here take priority over .env.
#
#   powershell -ExecutionPolicy Bypass -File .\start-local.ps1            start (keeps data)
#   powershell -ExecutionPolicy Bypass -File .\start-local.ps1 -Reset     start with fresh demo data
#
# Stop the app with Ctrl+C.
param([switch]$Reset)
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot

$bin = 'C:\Program Files\PostgreSQL\18\bin'
$data = Join-Path (Split-Path $PSScriptRoot -Parent) 'vidyaos-localdb'
$port = 55433

$env:DATABASE_URL = "postgres://owner@127.0.0.1:$port/vidyaos"
$env:DATABASE_URL_APP = "postgres://vidya_app:localpw123@127.0.0.1:$port/vidyaos"
$env:APP_DB_PASSWORD = 'localpw123'
$env:NODE_ENV = 'development'
$env:OTP_DEV_ECHO = 'true'
$env:SMS_PROVIDER = 'log'
$env:RUN_WORKER_IN_PROCESS = 'true'
$env:AUTH_RATE_LIMIT_PER_MIN = '100'

$fresh = -not (Test-Path (Join-Path $data 'PG_VERSION'))
if ($fresh) { & "$bin\initdb.exe" -D $data -U owner -A trust -E UTF8 --locale=C | Out-Null }

# Push notification keys for this computer only, kept outside the project folder.
$vapid = Join-Path $data 'vapid.env'
if (-not (Test-Path $vapid)) {
    npm run vapid -w apps/api | Where-Object { $_ -match '^VAPID_(PUBLIC|PRIVATE)_KEY=' } | Set-Content -Encoding ascii $vapid
}
Get-Content $vapid | ForEach-Object { $k, $v = $_ -split '=', 2; Set-Item "env:$k" $v.Trim() }

& "$bin\pg_ctl.exe" -D $data status | Out-Null
if ($LASTEXITCODE -ne 0) {
    # WaitForExit waits for pg_ctl only. (Start-Process -Wait would also wait for the database server itself.)
    $start = Start-Process -FilePath "$bin\pg_ctl.exe" -ArgumentList "-D `"$data`" -o `"-p $port -h 127.0.0.1`" -l `"$data\server.log`" -w start" -WindowStyle Hidden -PassThru
    $start.WaitForExit()
}

$exists = & "$bin\psql.exe" -h 127.0.0.1 -p $port -U owner -d postgres -tAc "select 1 from pg_database where datname='vidyaos'"
if ($exists -ne '1') {
    & "$bin\createdb.exe" -h 127.0.0.1 -p $port -U owner vidyaos
    $Reset = $true
}

if ($Reset) { npm run db:reset } else { npm run db:migrate }
if ($LASTEXITCODE -ne 0) { throw 'Database setup failed.' }

# The web app must be a production build, otherwise the service worker (offline, push) is switched off.
$env:NODE_ENV = 'production'
npm run build -w apps/web
if ($LASTEXITCODE -ne 0) { throw 'Web build failed.' }
$env:NODE_ENV = 'development'

Write-Host ''
Write-Host 'App:      http://localhost:4173'
Write-Host 'API docs: http://localhost:4000/api/docs'
Write-Host 'Password for every demo account: Demo@123'
Write-Host ''

# The API runs in the background of this window; the web server runs in front.
$api = Start-Process -FilePath 'cmd.exe' -ArgumentList '/c npm run dev -w apps/api' -NoNewWindow -PassThru
try { npm run preview -w apps/web }
finally { taskkill /T /F /PID $api.Id | Out-Null }
