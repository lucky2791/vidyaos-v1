# HTTPS certificate for running VidyaOS on a local network (used by start-local.ps1 -Lan).
# A certificate authority is made once and kept, so devices have to trust it only once.
# It is restricted to private network addresses and "localhost": even if its key leaked,
# it could not be used to impersonate a website on the internet.
param([Parameter(Mandatory)][string]$Dir, [Parameter(Mandatory)][string]$Ip)
$ErrorActionPreference = 'Stop'

if ($Ip -notmatch '^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)\d') { throw "$Ip is not a private network address." }

$openssl = @("$env:ProgramFiles\Git\usr\bin\openssl.exe", "$env:ProgramFiles\Git\mingw64\bin\openssl.exe") |
    Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $openssl) { $openssl = (Get-Command openssl -ErrorAction SilentlyContinue).Source }
if (-not $openssl) { throw 'OpenSSL is needed. Install Git for Windows, which includes it.' }

New-Item -ItemType Directory -Force $Dir | Out-Null
$ca = Join-Path $Dir 'ca.crt'
$caKey = Join-Path $Dir 'ca.key'

# openssl prints progress to stderr, so only its exit code is checked.
function Invoke-OpenSsl {
    $ErrorActionPreference = 'Continue'
    $out = & $openssl @args 2>&1
    if ($LASTEXITCODE -ne 0) { throw "OpenSSL failed: $out" }
}

# Passed to every request: on some computers OPENSSL_CONF points to a file that is not there.
$cnf = Join-Path $Dir 'ca.cnf'
@'
[req]
distinguished_name = dn
x509_extensions = ext
prompt = no
[dn]
CN = VidyaOS local network CA
[ext]
basicConstraints = critical,CA:TRUE,pathlen:0
keyUsage = critical,keyCertSign,cRLSign
subjectKeyIdentifier = hash
nameConstraints = critical,permitted;IP:10.0.0.0/255.0.0.0,permitted;IP:172.16.0.0/255.240.0.0,permitted;IP:192.168.0.0/255.255.0.0,permitted;IP:127.0.0.0/255.0.0.0,permitted;DNS:localhost
'@ | Set-Content -Encoding ascii $cnf

if (-not (Test-Path $ca) -or -not (Test-Path $caKey)) {
    Invoke-OpenSsl req -x509 -newkey rsa:2048 -nodes -sha256 -days 1825 -config $cnf -keyout $caKey -out $ca
}

# The server certificate is remade on every start, because the address can change.
$ext = Join-Path $Dir 'server.ext'
@"
basicConstraints = CA:FALSE
keyUsage = critical,digitalSignature,keyEncipherment
extendedKeyUsage = serverAuth
authorityKeyIdentifier = keyid
subjectAltName = IP:$Ip,IP:127.0.0.1,DNS:localhost
"@ | Set-Content -Encoding ascii $ext
$csr = Join-Path $Dir 'server.csr'
Invoke-OpenSsl req -new -config $cnf -newkey rsa:2048 -nodes -subj '/CN=VidyaOS' -keyout (Join-Path $Dir 'server.key') -out $csr
Invoke-OpenSsl x509 -req -sha256 -days 397 -in $csr -CA $ca -CAkey $caKey -CAcreateserial -extfile $ext -out (Join-Path $Dir 'server.crt')
