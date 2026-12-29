param(
    [string]$OutDir = (Join-Path $PSScriptRoot "generated"),
    [int]$Days = 365
)

$ErrorActionPreference = "Stop"

$opensslCmd = Get-Command openssl -ErrorAction SilentlyContinue
if ($opensslCmd) {
    $openssl = $opensslCmd.Source
} elseif (Test-Path "C:\Program Files\Git\mingw64\bin\openssl.exe") {
    $openssl = "C:\Program Files\Git\mingw64\bin\openssl.exe"
} elseif (Test-Path "C:\Program Files\Git\usr\bin\openssl.exe") {
    $openssl = "C:\Program Files\Git\usr\bin\openssl.exe"
} else {
    throw "OpenSSL is required to generate development mTLS certificates."
}

New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
Write-Host "Generating CircleUp development mTLS certificates in: $OutDir"
Write-Host "Using OpenSSL: $openssl"

# 1. Local development CA
& $openssl genrsa -out (Join-Path $OutDir "ca.key") 4096
& $openssl req -x509 -new -nodes -key (Join-Path $OutDir "ca.key") -sha256 -days $Days `
    -subj "/CN=CircleUp-Dev-Root-CA/O=CircleUp" `
    -out (Join-Path $OutDir "ca.crt")

# 2. Group Service certificate (serverAuth for :9093 + clientAuth for calling User Service :9091)
$groupExt = Join-Path $OutDir "group-server.ext"
@"
basicConstraints=CA:FALSE
keyUsage=critical,digitalSignature,keyEncipherment
extendedKeyUsage=serverAuth,clientAuth
subjectAltName=DNS:circleup-group,DNS:localhost
"@ | Set-Content -Path $groupExt -Encoding ascii

& $openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 -out (Join-Path $OutDir "group-server.key")
& $openssl req -new -key (Join-Path $OutDir "group-server.key") `
    -subj "/CN=circleup-group/O=CircleUp" `
    -out (Join-Path $OutDir "group-server.csr")
& $openssl x509 -req -in (Join-Path $OutDir "group-server.csr") `
    -CA (Join-Path $OutDir "ca.crt") -CAkey (Join-Path $OutDir "ca.key") -CAcreateserial `
    -out (Join-Path $OutDir "group-server.crt") -days $Days -sha256 `
    -extfile $groupExt

# 3. Expense Service client certificate (PKCS#8 key for Netty gRPC mTLS)
$expenseExt = Join-Path $OutDir "expense-client.ext"
@"
basicConstraints=CA:FALSE
keyUsage=critical,digitalSignature,keyEncipherment
extendedKeyUsage=clientAuth
subjectAltName=DNS:circleup-expense
"@ | Set-Content -Path $expenseExt -Encoding ascii

& $openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 -out (Join-Path $OutDir "expense-client.key")
& $openssl req -new -key (Join-Path $OutDir "expense-client.key") `
    -subj "/CN=circleup-expense/O=CircleUp" `
    -out (Join-Path $OutDir "expense-client.csr")
& $openssl x509 -req -in (Join-Path $OutDir "expense-client.csr") `
    -CA (Join-Path $OutDir "ca.crt") -CAkey (Join-Path $OutDir "ca.key") -CAcreateserial `
    -out (Join-Path $OutDir "expense-client.crt") -days $Days -sha256 `
    -extfile $expenseExt

# 4. Media Service client certificate (PKCS#8 key for Netty gRPC mTLS)
$mediaExt = Join-Path $OutDir "media-client.ext"
@"
basicConstraints=CA:FALSE
keyUsage=critical,digitalSignature,keyEncipherment
extendedKeyUsage=clientAuth
subjectAltName=DNS:circleup-media
"@ | Set-Content -Path $mediaExt -Encoding ascii

& $openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 -out (Join-Path $OutDir "media-client.key")
& $openssl req -new -key (Join-Path $OutDir "media-client.key") `
    -subj "/CN=circleup-media/O=CircleUp" `
    -out (Join-Path $OutDir "media-client.csr")
& $openssl x509 -req -in (Join-Path $OutDir "media-client.csr") `
    -CA (Join-Path $OutDir "ca.crt") -CAkey (Join-Path $OutDir "ca.key") -CAcreateserial `
    -out (Join-Path $OutDir "media-client.crt") -days $Days -sha256 `
    -extfile $mediaExt

# 5. User Service server certificate (PKCS#8 key for Netty gRPC TLS on :9091)
$userExt = Join-Path $OutDir "user-server.ext"
@"
basicConstraints=CA:FALSE
keyUsage=critical,digitalSignature,keyEncipherment
extendedKeyUsage=serverAuth
subjectAltName=DNS:circleup-user,DNS:localhost
"@ | Set-Content -Path $userExt -Encoding ascii

& $openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 -out (Join-Path $OutDir "user-server.key")
& $openssl req -new -key (Join-Path $OutDir "user-server.key") `
    -subj "/CN=circleup-user/O=CircleUp" `
    -out (Join-Path $OutDir "user-server.csr")
& $openssl x509 -req -in (Join-Path $OutDir "user-server.csr") `
    -CA (Join-Path $OutDir "ca.crt") -CAkey (Join-Path $OutDir "ca.key") -CAcreateserial `
    -out (Join-Path $OutDir "user-server.crt") -days $Days -sha256 `
    -extfile $userExt

# 6. Auth Service client certificate (PKCS#8 key for calling User Service SyncUserProfile)
$authExt = Join-Path $OutDir "auth-client.ext"
@"
basicConstraints=CA:FALSE
keyUsage=critical,digitalSignature,keyEncipherment
extendedKeyUsage=clientAuth
subjectAltName=DNS:circleup-auth
"@ | Set-Content -Path $authExt -Encoding ascii

& $openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 -out (Join-Path $OutDir "auth-client.key")
& $openssl req -new -key (Join-Path $OutDir "auth-client.key") `
    -subj "/CN=circleup-auth/O=CircleUp" `
    -out (Join-Path $OutDir "auth-client.csr")
& $openssl x509 -req -in (Join-Path $OutDir "auth-client.csr") `
    -CA (Join-Path $OutDir "ca.crt") -CAkey (Join-Path $OutDir "ca.key") -CAcreateserial `
    -out (Join-Path $OutDir "auth-client.crt") -days $Days -sha256 `
    -extfile $authExt

# 7. Call and Location Service client certificates
foreach ($service in @("call", "location")) {
    $client = Join-Path $OutDir "$service-client"
    @"
basicConstraints=CA:FALSE
keyUsage=critical,digitalSignature,keyEncipherment
extendedKeyUsage=clientAuth
subjectAltName=DNS:circleup-$service
"@ | Set-Content -Path "$client.ext" -Encoding ascii

    & $openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 -out "$client.key"
    & $openssl req -new -key "$client.key" `
        -subj "/CN=circleup-$service/O=CircleUp" `
        -out "$client.csr"
    & $openssl x509 -req -in "$client.csr" `
        -CA (Join-Path $OutDir "ca.crt") -CAkey (Join-Path $OutDir "ca.key") -CAcreateserial `
        -out "$client.crt" -days $Days -sha256 `
        -extfile "$client.ext"
}

# 8. Notification Service server certificate (PKCS#8 key for Netty gRPC mTLS on :9092)
if (-not (Test-Path (Join-Path $OutDir "notification-server.crt"))) {
    $notifExt = Join-Path $OutDir "notification-server.ext"
@"
basicConstraints=CA:FALSE
keyUsage=critical,digitalSignature,keyEncipherment
extendedKeyUsage=serverAuth
subjectAltName=DNS:circleup-notification,DNS:localhost
"@ | Set-Content -Path $notifExt -Encoding ascii

    & $openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 -out (Join-Path $OutDir "notification-server.key")
    & $openssl req -new -key (Join-Path $OutDir "notification-server.key") `
        -subj "/CN=circleup-notification/O=CircleUp" `
        -out (Join-Path $OutDir "notification-server.csr")
    & $openssl x509 -req -in (Join-Path $OutDir "notification-server.csr") `
        -CA (Join-Path $OutDir "ca.crt") -CAkey (Join-Path $OutDir "ca.key") -CAcreateserial `
        -out (Join-Path $OutDir "notification-server.crt") -days $Days -sha256 `
        -extfile $notifExt
}

# 9. Report Service client certificate (PKCS#8 key for Notification gRPC mTLS)
if (-not (Test-Path (Join-Path $OutDir "report-client.crt"))) {
    $reportExt = Join-Path $OutDir "report-client.ext"
@"
basicConstraints=CA:FALSE
keyUsage=critical,digitalSignature,keyEncipherment
extendedKeyUsage=clientAuth
subjectAltName=DNS:circleup-report
"@ | Set-Content -Path $reportExt -Encoding ascii

    & $openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 -out (Join-Path $OutDir "report-client.key")
    & $openssl req -new -key (Join-Path $OutDir "report-client.key") `
        -subj "/CN=circleup-report/O=CircleUp" `
        -out (Join-Path $OutDir "report-client.csr")
    & $openssl x509 -req -in (Join-Path $OutDir "report-client.csr") `
        -CA (Join-Path $OutDir "ca.crt") -CAkey (Join-Path $OutDir "ca.key") -CAcreateserial `
        -out (Join-Path $OutDir "report-client.crt") -days $Days -sha256 `
        -extfile $reportExt
}

# 10. Event Service client certificate (PKCS#8 key for Notification gRPC mTLS)
if (-not (Test-Path (Join-Path $OutDir "event-client.crt"))) {
    $eventExt = Join-Path $OutDir "event-client.ext"
@"
basicConstraints=CA:FALSE
keyUsage=critical,digitalSignature,keyEncipherment
extendedKeyUsage=clientAuth
subjectAltName=DNS:circleup-event
"@ | Set-Content -Path $eventExt -Encoding ascii

    & $openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 -out (Join-Path $OutDir "event-client.key")
    & $openssl req -new -key (Join-Path $OutDir "event-client.key") `
        -subj "/CN=circleup-event/O=CircleUp" `
        -out (Join-Path $OutDir "event-client.csr")
    & $openssl x509 -req -in (Join-Path $OutDir "event-client.csr") `
        -CA (Join-Path $OutDir "ca.crt") -CAkey (Join-Path $OutDir "ca.key") -CAcreateserial `
        -out (Join-Path $OutDir "event-client.crt") -days $Days -sha256 `
        -extfile $eventExt
}

# 11. Location Service client certificate (PKCS#8 key for Group gRPC mTLS)
if (-not (Test-Path (Join-Path $OutDir "location-client.crt"))) {
    $locationExt = Join-Path $OutDir "location-client.ext"
@"
basicConstraints=CA:FALSE
keyUsage=critical,digitalSignature,keyEncipherment
extendedKeyUsage=clientAuth
subjectAltName=DNS:circleup-location
"@ | Set-Content -Path $locationExt -Encoding ascii

    & $openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 -out (Join-Path $OutDir "location-client.key")
    & $openssl req -new -key (Join-Path $OutDir "location-client.key") `
        -subj "/CN=circleup-location/O=CircleUp" `
        -out (Join-Path $OutDir "location-client.csr")
    & $openssl x509 -req -in (Join-Path $OutDir "location-client.csr") `
        -CA (Join-Path $OutDir "ca.crt") -CAkey (Join-Path $OutDir "ca.key") -CAcreateserial `
        -out (Join-Path $OutDir "location-client.crt") -days $Days -sha256 `
        -extfile $locationExt
}

# 12. Chat Service client certificate (PKCS#8 key for User Service CheckFriendship gRPC mTLS)
if (-not (Test-Path (Join-Path $OutDir "chat-client.crt"))) {
    $chatExt = Join-Path $OutDir "chat-client.ext"
@"
basicConstraints=CA:FALSE
keyUsage=critical,digitalSignature,keyEncipherment
extendedKeyUsage=clientAuth
subjectAltName=DNS:circleup-chat
"@ | Set-Content -Path $chatExt -Encoding ascii

    & $openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 -out (Join-Path $OutDir "chat-client.key")
    & $openssl req -new -key (Join-Path $OutDir "chat-client.key") `
        -subj "/CN=circleup-chat/O=CircleUp" `
        -out (Join-Path $OutDir "chat-client.csr")
    & $openssl x509 -req -in (Join-Path $OutDir "chat-client.csr") `
        -CA (Join-Path $OutDir "ca.crt") -CAkey (Join-Path $OutDir "ca.key") -CAcreateserial `
        -out (Join-Path $OutDir "chat-client.crt") -days $Days -sha256 `
        -extfile $chatExt
}

# Note for Docker Desktop / WSL2: if any *.key is generated inside Linux with mode 0600 root:root,
# containers running as non-root appuser (UID 10001) cannot read the bind-mounted key.
# Ensure generated dev client keys are readable by UID 10001 (e.g., chmod 644 in local dev only).

Remove-Item -Force -ErrorAction SilentlyContinue (Join-Path $OutDir "*.csr"), (Join-Path $OutDir "*.ext"), (Join-Path $OutDir "*.srl")

Write-Host "Done. Generated/verified CA, group-server, user-server, notification-server, expense-client, media-client, auth-client, call-client, location-client, report-client, and event-client certs in $OutDir"
