# Runs VidyaOS on this computer. By default it uses its own local database; the .env file
# and the database named in it are not touched (the variables set here take priority).
#
#   powershell -ExecutionPolicy Bypass -File .\backend\start-local.ps1            start (keeps data)
#   powershell -ExecutionPolicy Bypass -File .\backend\start-local.ps1 -Reset     start with fresh demo data
#   powershell -ExecutionPolicy Bypass -File .\backend\start-local.ps1 -Lan       also open it to phones and computers
#                                                                          on this network, over HTTPS
#   (-Lan -Ip 192.168.1.20 chooses the address if this computer has several)
#   powershell -ExecutionPolicy Bypass -File .\backend\start-local.ps1 -Lan -Http  plain http on the network (no certificate);
#                                                                          phones then get no location, install, offline or push
#   powershell -ExecutionPolicy Bypass -File .\backend\start-local.ps1 -UseEnv    use the database and keys in backend\.env
#                                                                          (can be combined with -Lan)
#
# With -UseEnv the database is real: it is never reset or migrated by this script.
# After updating the code, back it up and run "npm run db:migrate" in backend\ yourself.
#
# Stop the app with Ctrl+C.
param([switch]$Reset, [switch]$Lan, [string]$Ip, [switch]$UseEnv, [switch]$Http)
$ErrorActionPreference = 'Stop'
# This file is in backend\; everything below is relative to the project folder.
$root = Split-Path $PSScriptRoot -Parent
Set-Location $root

# Passwords travel unencrypted over http, so it is not offered for the live database.
if ($Http -and $UseEnv) { throw '-Http cannot be combined with -UseEnv: real passwords and data would cross the network unencrypted.' }
if ($Http -and -not $Lan) { throw '-Http only applies with -Lan (this computer already uses http).' }
if ($UseEnv -and $Reset) { throw '-Reset erases a database. It is not allowed together with -UseEnv.' }
if ($UseEnv -and -not (Test-Path 'backend\.env')) { throw 'There is no backend\.env file.' }

$bin = 'C:\Program Files\PostgreSQL\18\bin'
$data = Join-Path (Split-Path $root -Parent) 'vidyaos-localdb'
$port = 55433
$backups = Join-Path (Split-Path $root -Parent) 'vidyaos-backups'
$backupScript = Join-Path $PSScriptRoot 'deploy\local-backup.ps1'
# SEO and speed reports of the website, shown in the platform console under Website.
$reports = Join-Path (Split-Path $root -Parent) 'vidyaos-reports'
$env:SEO_REPORT_DIR = $reports

# Install the packages the first time.
foreach ($folder in 'backend', 'frontend') {
    if (-not (Test-Path "$folder\node_modules")) {
        npm ci --prefix $folder
        if ($LASTEXITCODE -ne 0) { throw "Installing packages in $folder failed." }
    }
}

# The API (and a local database) are reachable from this computer only; the web server forwards /api to it.
$env:HOST = '127.0.0.1'
$env:VITE_API_PROXY = 'http://127.0.0.1:4000'
$env:LAN_TLS_KEY = ''
$env:LAN_TLS_CERT = ''

if (-not $UseEnv) {
    $env:DATABASE_URL = "postgres://owner@127.0.0.1:$port/vidyaos"
    $env:DATABASE_URL_APP = "postgres://vidya_app:localpw123@127.0.0.1:$port/vidyaos"
    $env:APP_DB_PASSWORD = 'localpw123'
    $env:NODE_ENV = 'development'
    $env:OTP_DEV_ECHO = 'true'
    $env:SMS_PROVIDER = 'log'
    $env:RUN_WORKER_IN_PROCESS = 'true'
    $env:AUTH_RATE_LIMIT_PER_MIN = '100'
    $env:BACKUP_DIR = $backups
    # School registration can be tried without real money (demo database only).
    $env:SIGNUP_TEST_PAYMENTS = 'true'
    # School addresses like http://kvp.localhost:4173 work on this computer (not from other devices).
    $env:BASE_DOMAIN = 'localhost'
    # Parents can try paying a fee with the test gateway (demo database only).
    $env:FEE_TEST_PAYMENTS = 'true'

    $fresh = -not (Test-Path (Join-Path $data 'PG_VERSION'))
    if ($fresh) { & "$bin\initdb.exe" -D $data -U owner -A trust -E UTF8 --locale=C | Out-Null }

    # Push notification keys for this computer only, kept outside the project folder.
    $vapid = Join-Path $data 'vapid.env'
    if (-not (Test-Path $vapid)) {
        npm run vapid --prefix backend | Where-Object { $_ -match '^VAPID_(PUBLIC|PRIVATE)_KEY=' } | Set-Content -Encoding ascii $vapid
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

    # Keep a copy of what is there before it is migrated or replaced.
    if ($exists -eq '1') { & $backupScript -Dir $backups -Port $port }

    if ($Reset) { npm run db:reset --prefix backend } else { npm run db:migrate --prefix backend }
    if ($LASTEXITCODE -ne 0) { throw 'Database setup failed.' }
    if ($exists -ne '1') { & $backupScript -Dir $backups -Port $port }
}

$url = 'http://localhost:4173'
if ($Lan) {
    if (-not $Ip) { $Ip = (Get-NetIPConfiguration | Where-Object { $_.IPv4DefaultGateway } | Select-Object -First 1).IPv4Address.IPAddress }
    if (-not $Ip) { throw 'No network connection found. Connect to Wi-Fi or give the address with -Ip.' }
    if ($Http) {
        $url = "http://${Ip}:4173"
    } else {
        $tls = Join-Path $data 'lan'
        & (Join-Path $PSScriptRoot 'deploy\lan-cert.ps1') -Dir $tls -Ip $Ip
        $env:LAN_TLS_KEY = Join-Path $tls 'server.key'
        $env:LAN_TLS_CERT = Join-Path $tls 'server.crt'
        $url = "https://${Ip}:4173"
    }
    $env:PUBLIC_APP_URL = $url
    $env:CORS_ORIGINS = $url
}

# Links the app builds (school addresses, webhooks) use the address it is served on.
if (-not $UseEnv) { $env:PUBLIC_APP_URL = $url }

# The demo database is for testing: the login page lists its accounts, also on the network.
# With the real database neither those accounts nor an OTP are ever shown on screen.
if ($UseEnv) {
    $env:VITE_DEMO_MODE = 'false'
    # Settings left over from a demo run in the same window must not reach the real database.
    Remove-Item env:FEE_TEST_PAYMENTS, env:SIGNUP_TEST_PAYMENTS -ErrorAction SilentlyContinue
    if ($Lan) { $env:OTP_DEV_ECHO = 'false' }
    # A database far away costs half a second a question: keep connections open and reuse the sign-in check for 20 seconds.
    $env:DB_IDLE_TIMEOUT_SECONDS = '0'
    $env:DB_WARM_CONNECTIONS = '4'
    $env:AUTH_CACHE_SECONDS = '20'
} else {
    $env:VITE_DEMO_MODE = 'true'
}

# The public website runs behind the app's address (port 3000 is internal).
$env:NODE_ENV = 'production'
$env:NEXT_PUBLIC_SITE_URL = $url
$env:NEXT_PUBLIC_APP_URL = ''
$env:VIDYAOS_API_URL = 'http://127.0.0.1:4000'
$env:SITE_PROXY = 'http://127.0.0.1:3000'
# Someone who types port 3000 is sent on to the real address.
$env:APP_REDIRECT = $url
if (Get-NetTCPConnection -State Listen -LocalPort 3000 -ErrorAction SilentlyContinue) { throw 'Port 3000 is in use. Close the program using it and start again.' }
npm run build --prefix frontend/website
if ($LASTEXITCODE -ne 0) { throw 'Website build failed.' }

# The web app must be a production build, otherwise the service worker (offline, push) is switched off.
$env:NODE_ENV = 'production'
npm run build --prefix frontend/app
if ($LASTEXITCODE -ne 0) { throw 'Web build failed.' }
if ($UseEnv) { Remove-Item env:NODE_ENV } else { $env:NODE_ENV = 'development' }
# Phones download this to trust the certificate. It holds no secret (the key stays in the data folder).
if ($Lan -and -not $Http) { Copy-Item (Join-Path $tls 'ca.crt') 'frontend\app\dist\vidyaos-ca.crt' -Force }

Write-Host ''
Write-Host "Website:  $url"
Write-Host "Login:    $url/login"
Write-Host "Register: $url/register"
if ($Lan -and -not $Http) {
    Write-Host "Phones:   first install the certificate from $url/vidyaos-ca.crt (see README)"
}
Write-Host 'API docs: http://localhost:4000/api/docs'
if ($UseEnv) { Write-Host 'Database: the one in backend\.env (live data)' } else { Write-Host 'Password for every demo account: Demo@123' }
Write-Host ''

# The API runs in the background of this window; the web server runs in front.
$api = Start-Process -FilePath 'cmd.exe' -ArgumentList '/c cd backend && npm run dev' -NoNewWindow -PassThru
$siteServer = Start-Process -FilePath 'cmd.exe' -ArgumentList '/c cd frontend\website && npx next start -H 127.0.0.1 -p 3000' -NoNewWindow -PassThru
$daily = $null
if (-not $UseEnv) {
    $daily = Start-Process -FilePath 'powershell.exe' -ArgumentList "-NoProfile -ExecutionPolicy Bypass -File `"$backupScript`" -Dir `"$backups`" -Port $port -EveryHours 24" -NoNewWindow -PassThru
}
$bind = if ($Lan) { '0.0.0.0' } else { '127.0.0.1' }
# Checks the website once it is up (in the background; it waits for the server).
$seo = Start-Process -FilePath 'cmd.exe' -ArgumentList "/c ping -n 20 127.0.0.1 >nul && cd frontend\website && node scripts\seo-audit.mjs http://127.0.0.1:3000 --out `"$reports`" && node scripts\perf-report.mjs http://127.0.0.1:3000 --out `"$reports`"" -NoNewWindow -PassThru
Set-Location frontend\app
try { & npx.cmd vite preview --port 4173 --host $bind --strictPort }
finally {
    taskkill /T /F /PID $api.Id | Out-Null
    taskkill /T /F /PID $siteServer.Id | Out-Null
    if (-not $seo.HasExited) { taskkill /T /F /PID $seo.Id | Out-Null }
    if ($daily) { taskkill /T /F /PID $daily.Id | Out-Null }
}
