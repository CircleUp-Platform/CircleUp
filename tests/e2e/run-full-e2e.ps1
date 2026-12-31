$ErrorActionPreference = "Stop"

$ComposeFile = Join-Path $PSScriptRoot "compose.full.yml"
$BaseUrl = "http://localhost:18085"
$Origin = "http://localhost:18085"

function New-RandomHex([int]$ByteCount) {
    $bytes = New-Object byte[] $ByteCount
    $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
    try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
    return ([System.BitConverter]::ToString($bytes) -replace '-', '').ToLowerInvariant()
}

function Invoke-Api {
    param(
        [string]$Method,
        [string]$Path,
        [object]$Body = $null,
        [string]$Token = $null,
        [string]$Cookie = $null
    )
    $headers = @{ Origin = $Origin }
    if ($Token) { $headers["Authorization"] = "Bearer $Token" }
    if ($Cookie) { $headers["Cookie"] = $Cookie }

    $params = @{
        Method = $Method
        Uri = "$BaseUrl$Path"
        Headers = $headers
        UseBasicParsing = $true
        TimeoutSec = 10
    }
    if ($null -ne $Body) {
        $params["ContentType"] = "application/json"
        $params["Body"] = ($Body | ConvertTo-Json -Depth 10 -Compress)
    }

    try {
        $resp = Invoke-WebRequest @params
        $json = $null
        if ($resp.Content -and ($resp.Content.Trim().StartsWith("{") -or $resp.Content.Trim().StartsWith("["))) {
            try { $json = $resp.Content | ConvertFrom-Json } catch { $json = $null }
        }
        $setCookie = $null
        if ($resp.Headers["Set-Cookie"]) {
            $setCookie = ($resp.Headers["Set-Cookie"] -split ';', 2)[0].Trim()
        }
        return [pscustomobject]@{ Status = [int]$resp.StatusCode; Json = $json; SetCookie = $setCookie }
    } catch {
        $status = -1
        $json = $null
        if ($_.Exception.Response) {
            $status = [int]$_.Exception.Response.StatusCode.value__
            try {
                $content = $null
                if ($_.ErrorDetails -and $_.ErrorDetails.Message) {
                    $content = $_.ErrorDetails.Message
                } else {
                    $stream = $_.Exception.Response.GetResponseStream()
                    if ($stream) {
                        $reader = New-Object System.IO.StreamReader($stream)
                        $content = $reader.ReadToEnd()
                        $reader.Dispose()
                    }
                }
                if ($content) { $json = $content | ConvertFrom-Json }
            } catch { $json = $null }
        }
        return [pscustomobject]@{ Status = $status; Json = $json; SetCookie = $null }
    }
}

function Get-SafeResponseDiagnostic([object]$Response) {
    if ($null -eq $Response) { return "response=<null>" }
    $status = $Response.Status
    if ($null -eq $Response.Json) { return "status=$status json=<null>" }
    $keys = @($Response.Json.PSObject.Properties.Name) -join ","
    $code = $null
    if ($Response.Json.PSObject.Properties["code"]) {
        $code = [string]$Response.Json.code
    }
    if ($code) {
        return "status=$status code=$code keys=[$keys]"
    }
    return "status=$status keys=[$keys]"
}

function Get-RequiredPresignedUrl {
    param(
        [string]$Name,
        [object]$Response,
        [int]$ExpectedStatus,
        [string]$PropertyName
    )
    if ($null -eq $Response -or $Response.Status -ne $ExpectedStatus) {
        return [pscustomobject]@{ Ok = $false; Url = $null; Detail = (Get-SafeResponseDiagnostic $Response) }
    }
    if ($null -eq $Response.Json -or -not $Response.Json.PSObject.Properties[$PropertyName]) {
        return [pscustomobject]@{ Ok = $false; Url = $null; Detail = (Get-SafeResponseDiagnostic $Response) }
    }
    $urlValue = [string]$Response.Json.$PropertyName
    if ([string]::IsNullOrWhiteSpace($urlValue)) {
        return [pscustomobject]@{ Ok = $false; Url = $null; Detail = ("$PropertyName is empty; " + (Get-SafeResponseDiagnostic $Response)) }
    }
    return [pscustomobject]@{ Ok = $true; Url = $urlValue; Detail = "" }
}

$script:Passed = 0
$script:Failed = 0
function Assert-Status([string]$Name, [int]$Actual, [int]$Expected) {
    if ($Actual -eq $Expected) {
        $script:Passed++
        Write-Output "PASS | $Name | expected=$Expected actual=$Actual"
    } else {
        $script:Failed++
        Write-Output "FAIL | $Name | expected=$Expected actual=$Actual"
    }
}
function Assert-True([string]$Name, [bool]$Condition, [string]$Detail = "") {
    if ($Condition) {
        $script:Passed++
        Write-Output "PASS | $Name"
    } else {
        $script:Failed++
        Write-Output "FAIL | $Name | $Detail"
    }
}

$env:E2E_DB_PASSWORD = New-RandomHex 24
$env:E2E_JWT_SECRET = New-RandomHex 32
$env:E2E_OUTBOX_KEY = New-RandomHex 32
$env:E2E_MINIO_KEY = "e2eminio$(New-RandomHex 4)"
$env:E2E_MINIO_SECRET = New-RandomHex 20
$env:E2E_RULES_TOKEN = New-RandomHex 32
$certDir = Join-Path ([System.IO.Path]::GetTempPath()) "circleup-e2e-certs-$(New-RandomHex 8)"
$env:E2E_CERTS_DIR = $certDir

$ownerEmail = "full-owner-$(New-RandomHex 4)@example.test"
$inviteeEmail = "full-invitee-$(New-RandomHex 4)@example.test"
$outsiderEmail = "full-outsider-$(New-RandomHex 4)@example.test"
$pw = "FullE2e!$(New-RandomHex 6)"
$newPw = "FullNew!$(New-RandomHex 6)"

try {
    $generator = Join-Path $PSScriptRoot "../../infrastructure/certs/generate-dev-certs"
    if ($IsWindows) {
        & "$generator.ps1" -OutDir $certDir
    } else {
        bash "$generator.sh" $certDir
        if ($LASTEXITCODE -ne 0) { throw "Failed to generate E2E mTLS identities" }
    }
    Remove-Item -LiteralPath (Join-Path $certDir "ca.key")
    Write-Output "=== Starting isolated gateway stack (circleup-e2e-full) ==="
    docker compose -p circleup-e2e-full -f $ComposeFile up -d --wait
    if ($LASTEXITCODE -ne 0) { throw "Failed to start isolated gateway E2E stack" }

    # Create disposable MinIO bucket
    docker exec circleup-full-minio mc alias set local http://127.0.0.1:9000 $env:E2E_MINIO_KEY $env:E2E_MINIO_SECRET | Out-Null
    docker exec circleup-full-minio mc mb --ignore-existing local/circleup-media | Out-Null

    Write-Output "=== 1. Gateway & Security Baseline ==="
    Assert-Status "Gateway /health" (Invoke-Api GET "/health").Status 200
    Assert-Status "Location WebSocket requires a WebSocket handshake" (Invoke-Api GET "/api/location/ws").Status 400
    Assert-Status "Notifications require authentication" (Invoke-Api GET "/api/notifications").Status 401
    Assert-Status "Platform rules stay behind the gateway" (Invoke-Api GET "/internal/rules/resolve?ruleKey=group.size.max").Status 404
    $rulesUrl = "http://full-auth:8081/internal/rules/resolve?ruleKey=group.size.max"
    $status = docker exec circleup-full-group curl -sS -o /dev/null -w '%{http_code}' $rulesUrl
    Assert-Status "Missing platform rules token is rejected" ([int]$status) 401
    $status = docker exec circleup-full-group curl -sS -o /dev/null -w '%{http_code}' -H "X-Internal-Service-Token: $env:E2E_RULES_TOKEN" -H "X-Caller-Service: group-service" $rulesUrl
    Assert-Status "Authorized Group Service can resolve a platform rule" ([int]$status) 200
    Assert-Status "Block /actuator/health" (Invoke-Api GET "/actuator/health").Status 404
    Assert-Status "Unauth /api/auth/me" (Invoke-Api GET "/api/auth/me").Status 401
    Assert-Status "Unauth /api/users/me" (Invoke-Api GET "/api/users/me").Status 401
    Assert-Status "Unauth /api/groups" (Invoke-Api GET "/api/groups").Status 401
    Assert-Status "Unauth /api/expenses/group/00000000-0000-0000-0000-000000000001" (Invoke-Api GET "/api/expenses/group/00000000-0000-0000-0000-000000000001").Status 401
    Assert-Status "Unauth /api/media/groups/00000000-0000-0000-0000-000000000001/albums" (Invoke-Api GET "/api/media/groups/00000000-0000-0000-0000-000000000001/albums").Status 401
    Assert-Status "Unauth /api/location/groups/00000000-0000-0000-0000-000000000001/live" (Invoke-Api GET "/api/location/groups/00000000-0000-0000-0000-000000000001/live").Status 401
    Assert-Status "Invalid JWT /api/users/me" (Invoke-Api GET "/api/users/me" -Token "bad.jwt.token").Status 401

    Write-Output "=== 2. Auth Service (Register, OTP Gate & Login) ==="
    $rOwner = Invoke-Api POST "/api/auth/register" @{ email = $ownerEmail; password = $pw }
    $rInvitee = Invoke-Api POST "/api/auth/register" @{ email = $inviteeEmail; password = $pw }
    $rOutsider = Invoke-Api POST "/api/auth/register" @{ email = $outsiderEmail; password = $pw }
    Assert-Status "Register owner (pending OTP)" $rOwner.Status 202
    Assert-Status "Register invitee (pending OTP)" $rInvitee.Status 202
    Assert-Status "Register outsider (pending OTP)" $rOutsider.Status 202
    Assert-True "Owner registration returns null accessToken before OTP" ($null -eq $rOwner.Json.accessToken)
    Assert-True "Invitee registration returns null accessToken before OTP" ($null -eq $rInvitee.Json.accessToken)
    Assert-True "Outsider registration returns null accessToken before OTP" ($null -eq $rOutsider.Json.accessToken)

    Assert-Status "Login owner blocked before OTP verification" (Invoke-Api POST "/api/auth/login" @{ email = $ownerEmail; password = $pw }).Status 403
    Assert-Status "Login invitee blocked before OTP verification" (Invoke-Api POST "/api/auth/login" @{ email = $inviteeEmail; password = $pw }).Status 403
    Assert-Status "Login outsider blocked before OTP verification" (Invoke-Api POST "/api/auth/login" @{ email = $outsiderEmail; password = $pw }).Status 403

    # Verify the three disposable E2E accounts directly in the isolated E2E Postgres container
    # (no SMTP server is deployed in compose.full.yml; production OTP gating remains fully active).
    $verifySql = "UPDATE auth.users SET email_verified = true, enabled = true WHERE LOWER(email) IN ('$ownerEmail', '$inviteeEmail', '$outsiderEmail');"
    docker exec circleup-full-postgres psql -v ON_ERROR_STOP=1 -U e2e_user -d circleup_e2e_full -c $verifySql | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "Failed to mark disposable E2E accounts verified in isolated Postgres" }

    $lOwner = Invoke-Api POST "/api/auth/login" @{ email = $ownerEmail; password = $pw }
    $lInvitee = Invoke-Api POST "/api/auth/login" @{ email = $inviteeEmail; password = $pw }
    $lOutsider = Invoke-Api POST "/api/auth/login" @{ email = $outsiderEmail; password = $pw }
    Assert-Status "Login owner" $lOwner.Status 200
    Assert-Status "Login invitee" $lInvitee.Status 200
    Assert-Status "Login outsider" $lOutsider.Status 200

    $ownerToken = $lOwner.Json.accessToken
    $ownerId = $lOwner.Json.user.id
    $ownerCookie = $lOwner.SetCookie
    $inviteeToken = $lInvitee.Json.accessToken
    $inviteeId = $lInvitee.Json.user.id
    $outsiderToken = $lOutsider.Json.accessToken
    $outsiderId = $lOutsider.Json.user.id

    Write-Output "=== 3. User Service (Profile CRUD & Authz) ==="
    $uOwnerCreate = Invoke-Api POST "/api/users" @{ fullName = "Owner E2E"; email = $ownerEmail; bio = "Initial bio" } -Token $ownerToken
    Assert-Status "Create owner profile" $uOwnerCreate.Status 201
    Assert-True "Profile userId equals JWT sub" ($uOwnerCreate.Json.userId -eq $ownerId)
    Assert-Status "Create invitee profile" (Invoke-Api POST "/api/users" @{ fullName = "Invitee E2E"; email = $inviteeEmail } -Token $inviteeToken).Status 201
    Assert-Status "Create outsider profile" (Invoke-Api POST "/api/users" @{ fullName = "Outsider E2E"; email = $outsiderEmail } -Token $outsiderToken).Status 201

    $uMe = Invoke-Api GET "/api/users/me" -Token $ownerToken
    Assert-Status "GET /api/users/me" $uMe.Status 200
    Assert-True "GET /api/users/me returns owner" ($uMe.Json.userId -eq $ownerId)
    Assert-Status "GET other user public profile" (Invoke-Api GET "/api/users/$inviteeId" -Token $ownerToken).Status 200
    $uUpd = Invoke-Api PUT "/api/users/$ownerId" @{ fullName = "Owner Updated"; bio = "Updated bio" } -Token $ownerToken
    Assert-Status "Update own profile" $uUpd.Status 200
    Assert-True "Updated fullName persisted" ($uUpd.Json.fullName -eq "Owner Updated")
    Assert-Status "Outsider cannot modify owner profile" (Invoke-Api PUT "/api/users/$ownerId" @{ fullName = "Hijacked" } -Token $outsiderToken).Status 403

    Write-Output "=== 4. Group Service + LIVE User Directory Integration ==="
    $gCreate = Invoke-Api POST "/api/groups" @{ name = "Full E2E Group"; description = "5-service journey" } -Token $ownerToken
    Assert-Status "Create group" $gCreate.Status 201
    $groupId = $gCreate.Json.groupId
    Assert-Status "Get group (owner)" (Invoke-Api GET "/api/groups/$groupId" -Token $ownerToken).Status 200
    Assert-Status "Get group (outsider forbidden)" (Invoke-Api GET "/api/groups/$groupId" -Token $outsiderToken).Status 403
    Assert-Status "Update group (owner)" (Invoke-Api PUT "/api/groups/$groupId" @{ name = "Full E2E Group Updated" } -Token $ownerToken).Status 200
    Assert-Status "Update group (outsider forbidden)" (Invoke-Api PUT "/api/groups/$groupId" @{ name = "Hack" } -Token $outsiderToken).Status 403

    # LIVE GROUP_VERIFY_INVITEE_EXISTS=true against full-user:8081!
    $iUnknown = Invoke-Api POST "/api/groups/$groupId/invitations" @{ inviteeUserId = "00000000-0000-0000-0000-000000000888" } -Token $ownerToken
    Assert-Status "Live User check rejects nonexistent invitee" $iUnknown.Status 400
    $iCreate = Invoke-Api POST "/api/groups/$groupId/invitations" @{ inviteeUserId = $inviteeId } -Token $ownerToken
    Assert-Status "Live User check allows real invitee" $iCreate.Status 201
    $invId = $iCreate.Json.invitationId
    $receivedInvitation = $false
    for ($attempt = 0; $attempt -lt 10; $attempt++) {
        $notifications = Invoke-Api GET "/api/notifications" -Token $inviteeToken
        if ($notifications.Status -eq 200 -and ($notifications.Json.content | Where-Object {
            $_.type -eq "GROUP_INVITATION" -and $_.referenceId -eq $invId
        })) {
            $receivedInvitation = $true
            break
        }
        Start-Sleep -Seconds 1
    }
    Assert-True "Invitee receives the real Group-to-Notification mTLS event" $receivedInvitation
    Assert-Status "Outsider cannot accept invite" (Invoke-Api POST "/api/invitations/$invId/accept" @{} -Token $outsiderToken).Status 403
    Assert-Status "Invitee accepts invite" (Invoke-Api POST "/api/invitations/$invId/accept" @{} -Token $inviteeToken).Status 200
    $members = Invoke-Api GET "/api/groups/$groupId/members" -Token $inviteeToken
    Assert-Status "Member lists group members" $members.Status 200
    Assert-True "Group has 2 members" ($members.Json.Count -eq 2)

    Write-Output "=== 5. Expense Service + LIVE Group Membership Authz ==="
    $expPayload = @{
        groupId = $groupId
        description = "E2E Dinner"
        totalAmount = 100.00
        splitType = "EQUAL"
        paidByUserId = $ownerId
        expenseDate = (Get-Date -Format "yyyy-MM-dd")
        participants = @(
            @{ userId = $ownerId },
            @{ userId = $inviteeId }
        )
    }
    $eCreate = Invoke-Api POST "/api/expenses" $expPayload -Token $ownerToken
    Assert-Status "Create group expense (owner)" $eCreate.Status 201
    $expenseId = $eCreate.Json.id
    Assert-Status "Get expense (member)" (Invoke-Api GET "/api/expenses/$expenseId" -Token $inviteeToken).Status 200
    Assert-Status "Get expense (outsider forbidden - INT-001)" (Invoke-Api GET "/api/expenses/$expenseId" -Token $outsiderToken).Status 403
    Assert-Status "List group expenses (member)" (Invoke-Api GET "/api/expenses/group/$groupId" -Token $inviteeToken).Status 200
    Assert-Status "List group expenses (outsider forbidden)" (Invoke-Api GET "/api/expenses/group/$groupId" -Token $outsiderToken).Status 403
    $expPayload.description = "E2E Dinner Updated"
    $expPayload.totalAmount = 120.00
    Assert-Status "Update expense (owner)" (Invoke-Api PUT "/api/expenses/$expenseId" $expPayload -Token $ownerToken).Status 200
    Assert-Status "Update expense (outsider forbidden)" (Invoke-Api PUT "/api/expenses/$expenseId" $expPayload -Token $outsiderToken).Status 403

    Write-Output "=== 6. Media Service + MinIO + LIVE Group Membership Authz ==="
    $aCreate = Invoke-Api POST "/api/media/albums" @{ groupId = $groupId; title = "E2E Album"; description = "Test" } -Token $ownerToken
    Assert-Status "Create album (owner)" $aCreate.Status 201
    $albumId = $aCreate.Json.id
    Assert-Status "List group albums (member)" (Invoke-Api GET "/api/media/groups/$groupId/albums" -Token $inviteeToken).Status 200
    Assert-Status "List group albums (outsider forbidden - INT-002)" (Invoke-Api GET "/api/media/groups/$groupId/albums" -Token $outsiderToken).Status 403

    # Tiny valid 1x1 PNG (67 bytes)
    $pngBytes = [Convert]::FromBase64String("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==")
    $uInit = Invoke-Api POST "/api/media/upload-url" @{
        groupId = $groupId
        albumId = $albumId
        originalFilename = "tiny.png"
        contentType = "image/png"
        fileSizeBytes = $pngBytes.Length
        mediaType = "IMAGE"
        caption = "E2E PNG"
    } -Token $ownerToken
    Assert-Status "Initiate presigned upload URL" $uInit.Status 201
    $mediaId = if ($uInit.Json) { $uInit.Json.mediaId } else { $null }
    $putCheck = Get-RequiredPresignedUrl -Name "Upload URL response" -Response $uInit -ExpectedStatus 201 -PropertyName "uploadUrl"
    Assert-True "Upload URL response has valid uploadUrl" $putCheck.Ok $putCheck.Detail

    if ($putCheck.Ok) {
        $putResp = Invoke-WebRequest -Method PUT -Uri $putCheck.Url -Body $pngBytes -ContentType "image/png" -UseBasicParsing -TimeoutSec 10
        Assert-Status "PUT PNG to MinIO presigned URL" ([int]$putResp.StatusCode) 200
    } else {
        Assert-True "PUT PNG to MinIO presigned URL" $false "Skipped PUT because uploadUrl was missing or invalid"
    }

    $uComp = Invoke-Api POST "/api/media/complete" @{ mediaId = $mediaId } -Token $ownerToken
    Assert-Status "Complete media upload" $uComp.Status 200
    Assert-Status "Get media metadata (member)" (Invoke-Api GET "/api/media/$mediaId" -Token $inviteeToken).Status 200
    Assert-Status "Get media metadata (outsider forbidden)" (Invoke-Api GET "/api/media/$mediaId" -Token $outsiderToken).Status 403

    $dl = Invoke-Api GET "/api/media/$mediaId/download-url" -Token $inviteeToken
    Assert-Status "Generate download URL (member)" $dl.Status 200
    Assert-Status "Generate download URL (outsider forbidden)" (Invoke-Api GET "/api/media/$mediaId/download-url" -Token $outsiderToken).Status 403
    $dlCheck = Get-RequiredPresignedUrl -Name "Download URL response" -Response $dl -ExpectedStatus 200 -PropertyName "downloadUrl"
    Assert-True "Download URL response has valid downloadUrl" $dlCheck.Ok $dlCheck.Detail
    if ($dlCheck.Ok) {
        $getResp = Invoke-WebRequest -Method GET -Uri $dlCheck.Url -UseBasicParsing -TimeoutSec 10
        Assert-Status "GET PNG from MinIO presigned URL" ([int]$getResp.StatusCode) 200
    } else {
        Assert-True "GET PNG from MinIO presigned URL" $false "Skipped GET because downloadUrl was missing or invalid"
    }

    Write-Output "=== 6B. Location Service REST + WebSocket/STOMP ==="
    function Send-StompFrame([System.Net.WebSockets.ClientWebSocket]$Ws, [string]$Frame, [int]$TimeoutMs = 5000) {
        $bytes = [System.Text.Encoding]::UTF8.GetBytes($Frame)
        $seg = New-Object System.ArraySegment[byte](,$bytes)
        $cts = New-Object System.Threading.CancellationTokenSource($TimeoutMs)
        try {
            $Ws.SendAsync($seg, [System.Net.WebSockets.WebSocketMessageType]::Text, $true, $cts.Token).GetAwaiter().GetResult() | Out-Null
        } finally { $cts.Dispose() }
    }
    function Receive-StompFrame([System.Net.WebSockets.ClientWebSocket]$Ws, [int]$TimeoutMs = 10000) {
        $buf = New-Object byte[] 8192
        $ms = New-Object System.IO.MemoryStream
        $cts = New-Object System.Threading.CancellationTokenSource($TimeoutMs)
        try {
            do {
                $seg = New-Object System.ArraySegment[byte](,$buf)
                $res = $Ws.ReceiveAsync($seg, $cts.Token).GetAwaiter().GetResult()
                if ($res.MessageType -eq [System.Net.WebSockets.WebSocketMessageType]::Close) {
                    return "__CLOSED__"
                }
                if ($res.Count -gt 0) { $ms.Write($buf, 0, $res.Count) }
            } while (-not $res.EndOfMessage)
            return [System.Text.Encoding]::UTF8.GetString($ms.ToArray())
        } catch {
            return "__ERROR__:$($_.Exception.GetType().Name)"
        } finally {
            $ms.Dispose()
            $cts.Dispose()
        }
    }
    function Connect-Stomp([string]$WsUrl, [string]$WsOrigin, [string]$JwtToken) {
        $ws = New-Object System.Net.WebSockets.ClientWebSocket
        $ws.Options.SetRequestHeader("Origin", $WsOrigin)
        $cts = New-Object System.Threading.CancellationTokenSource(10000)
        try {
            $ws.ConnectAsync([Uri]$WsUrl, $cts.Token).GetAwaiter().GetResult()
        } finally { $cts.Dispose() }
        Send-StompFrame $ws ("CONNECT`naccept-version:1.2`nhost:localhost`nAuthorization:Bearer $JwtToken`n`n`0")
        $reply = Receive-StompFrame $ws 10000
        return [pscustomobject]@{ Socket = $ws; Reply = $reply }
    }

    Assert-Status "Chat requires authentication" (Invoke-Api GET "/api/chat/conversations").Status 401
    Assert-Status "Chat WebSocket requires a WebSocket handshake" (Invoke-Api GET "/api/chat/ws").Status 400
    Assert-Status "Non-member cannot open group chat" (Invoke-Api POST "/api/chat/conversations/group/$groupId" @{} -Token $outsiderToken).Status 403
    $chat = Invoke-Api POST "/api/chat/conversations/group/$groupId" @{} -Token $ownerToken
    Assert-Status "Group member opens Chat conversation" $chat.Status 200
    $chatId = $chat.Json.conversationId
    $chatRead = Invoke-Api POST "/api/chat/conversations/group/$groupId" @{} -Token $inviteeToken
    Assert-Status "Second member opens same Chat conversation" $chatRead.Status 200
    Assert-True "Both members share the same conversation" ($chatId -eq $chatRead.Json.conversationId)
    $chatSocket = Connect-Stomp "ws://localhost:18085/api/chat/ws" $Origin $inviteeToken
    try {
        Assert-True "Chat WebSocket accepts a member JWT" ($chatSocket.Reply -match "^CONNECTED")
    } finally {
        $chatSocket.Socket.Dispose()
    }
    $message = Invoke-Api POST "/api/chat/conversations/$chatId/messages" @{content="CircleUp CI message";messageType="TEXT"} -Token $ownerToken
    Assert-Status "Chat message persisted" $message.Status 201
    $history = Invoke-Api GET "/api/chat/conversations/$chatId/messages" -Token $inviteeToken
    Assert-Status "Second member reads Chat history" $history.Status 200
    Assert-True "Chat history contains the persisted message" ([bool]($history.Json.items | Where-Object { $_.messageId -eq $message.Json.messageId }))

    Assert-Status "Location session inactive before start" (Invoke-Api GET "/api/location/groups/$groupId/sessions/me" -Token $ownerToken).Status 404

    $locStart = Invoke-Api POST "/api/location/groups/$groupId/sessions/start" @{ durationMinutes = 30 } -Token $ownerToken
    Assert-Status "Location start session (owner)" $locStart.Status 200
    Assert-True "Location session status is ACTIVE" ($locStart.Json.status -eq "ACTIVE" -and $locStart.Json.userId -eq $ownerId)
    $receivedLocation = $false
    for ($attempt = 0; $attempt -lt 10; $attempt++) {
        $notifications = Invoke-Api GET "/api/notifications" -Token $inviteeToken
        if ($notifications.Status -eq 200 -and ($notifications.Json.content | Where-Object {
            $_.type -eq "LOCATION_SHARING_STARTED" -and $_.groupId -eq $groupId
        })) {
            $receivedLocation = $true
            break
        }
        Start-Sleep -Seconds 1
    }
    Assert-True "Location sharing notifies the other member over mTLS" $receivedLocation


    $lat = 12.9716
    $lng = 77.5946
    $acc = 12.5
    $locUpd = Invoke-Api PUT "/api/location/groups/$groupId/coordinates" @{ latitude = $lat; longitude = $lng; accuracyMeters = $acc } -Token $ownerToken
    Assert-Status "Location update coordinates (owner)" $locUpd.Status 200

    $locLive = Invoke-Api GET "/api/location/groups/$groupId/live" -Token $inviteeToken
    Assert-Status "Location live list (invitee member)" $locLive.Status 200
    $ownerLive = $locLive.Json.activeMembers | Where-Object { $_.userId -eq $ownerId } | Select-Object -First 1
    Assert-True "Location live includes owner coordinates" (
        $null -ne $ownerLive -and
        [Math]::Abs([double]$ownerLive.latitude - $lat) -lt 0.0001 -and
        [Math]::Abs([double]$ownerLive.longitude - $lng) -lt 0.0001
    )

    Assert-Status "Location live list (outsider forbidden)" (Invoke-Api GET "/api/location/groups/$groupId/live" -Token $outsiderToken).Status 403

    # WebSocket/STOMP test: invitee receives LOCATION_UPDATED after REST update; outsider SUBSCRIBE rejected
    $wsUrl = "ws://localhost:18085/api/location/ws"
    $wsInv = $null
    $wsOut = $null
    try {
        $connInv = Connect-Stomp $wsUrl $Origin $inviteeToken
        $wsInv = $connInv.Socket
        Assert-True "STOMP CONNECT succeeds (invitee)" ($connInv.Reply -match "^CONNECTED")

        Send-StompFrame $wsInv "SUBSCRIBE`nid:sub-inv-0`ndestination:/topic/groups.$groupId.location`n`n`0"
        Start-Sleep -Milliseconds 400

        # Wait >= minUpdateInterval (2s) before next coordinate update
        Start-Sleep -Milliseconds 2200
        $wsLat = 12.9810
        $wsLng = 77.6020
        $wsAcc = 8.0
        $locUpd2 = Invoke-Api PUT "/api/location/groups/$groupId/coordinates" @{ latitude = $wsLat; longitude = $wsLng; accuracyMeters = $wsAcc } -Token $ownerToken
        Assert-Status "Location second update triggers STOMP broadcast" $locUpd2.Status 200

        $receivedFrame = Receive-StompFrame $wsInv 10000
        $eventJson = $null
        if ($receivedFrame -match "LOCATION_UPDATED") {
            $sep = if ($receivedFrame.Contains("`r`n`r`n")) { "`r`n`r`n" } else { "`n`n" }
            $bodyIdx = $receivedFrame.IndexOf($sep)
            if ($bodyIdx -ge 0) {
                $rawBody = $receivedFrame.Substring($bodyIdx + $sep.Length).Trim([char]0, "`r", "`n")
                try { $eventJson = $rawBody | ConvertFrom-Json } catch { $eventJson = $null }
            }
        }
        $frameKind = if ([string]::IsNullOrEmpty($receivedFrame)) { "EMPTY" } else { ($receivedFrame -split "`r?`n", 2)[0] }
        Assert-True "STOMP receives LOCATION_UPDATED with matching coordinates" (
            $null -ne $eventJson -and
            $eventJson.eventType -eq "LOCATION_UPDATED" -and
            $eventJson.groupId -eq $groupId -and
            $eventJson.userId -eq $ownerId -and
            [Math]::Abs([double]$eventJson.latitude - $wsLat) -lt 0.0001 -and
            [Math]::Abs([double]$eventJson.longitude - $wsLng) -lt 0.0001
        ) "frameKind=$frameKind"

        # Unauthorized SUBSCRIBE check (outsider)
        $connOut = Connect-Stomp $wsUrl $Origin $outsiderToken
        $wsOut = $connOut.Socket
        Assert-True "STOMP CONNECT succeeds (outsider)" ($connOut.Reply -match "^CONNECTED")
        Send-StompFrame $wsOut "SUBSCRIBE`nid:sub-out-0`ndestination:/topic/groups.$groupId.location`n`n`0"
        $outReply = Receive-StompFrame $wsOut 5000
        Assert-True "STOMP unauthorized SUBSCRIBE rejected (outsider)" ($outReply -match "^ERROR" -or $outReply -eq "__CLOSED__" -or $outReply -match "^__ERROR__")
    } finally {
        foreach ($sock in @($wsInv, $wsOut)) {
            if ($null -ne $sock) {
                try {
                    if ($sock.State -eq [System.Net.WebSockets.WebSocketState]::Open) {
                        $ctsClose = New-Object System.Threading.CancellationTokenSource(3000)
                        try {
                            $sock.CloseAsync([System.Net.WebSockets.WebSocketCloseStatus]::NormalClosure, "done", $ctsClose.Token).GetAwaiter().GetResult() | Out-Null
                        } finally { $ctsClose.Dispose() }
                    }
                } catch {}
                $sock.Dispose()
            }
        }
    }

    $locStop = Invoke-Api POST "/api/location/groups/$groupId/sessions/stop" @{} -Token $ownerToken
    Assert-Status "Location stop session (owner)" $locStop.Status 200
    Assert-True "Location session status is STOPPED" ($locStop.Json.status -eq "STOPPED")
    Assert-Status "Location session inactive after stop" (Invoke-Api GET "/api/location/groups/$groupId/sessions/me" -Token $ownerToken).Status 404

    Write-Output "=== 7. Auth Logout, Refresh & Immediate Revocation Across ALL 5 Resource Servers ==="
    Assert-Status "Logout (owner)" (Invoke-Api POST "/api/auth/logout" -Cookie $ownerCookie).Status 204
    Assert-Status "Refresh fails after logout" (Invoke-Api POST "/api/auth/refresh" -Cookie $ownerCookie).Status 401

    $lFresh = Invoke-Api POST "/api/auth/login" @{ email = $ownerEmail; password = $pw }
    $freshToken = $lFresh.Json.accessToken
    Assert-Status "Change password (triggers ver increment)" (Invoke-Api POST "/api/auth/change-password" @{ currentPassword = $pw; newPassword = $newPw } -Token $freshToken).Status 200

    $rUser = Invoke-Api GET "/api/users/me" -Token $freshToken
    $rGroup = Invoke-Api GET "/api/groups" -Token $freshToken
    $rExp = Invoke-Api GET "/api/expenses/group/$groupId" -Token $freshToken
    $rMedia = Invoke-Api GET "/api/media/groups/$groupId/albums" -Token $freshToken
    $rLocation = Invoke-Api GET "/api/location/groups/$groupId/live" -Token $freshToken
    Assert-Status "Revoked JWT rejected by User Service" $rUser.Status 401
    Assert-Status "Revoked JWT rejected by Group Service" $rGroup.Status 401
    Assert-Status "Revoked JWT rejected by Expense Service" $rExp.Status 401
    Assert-Status "Revoked JWT rejected by Media Service" $rMedia.Status 401
    Assert-Status "Revoked JWT rejected by Location Service" $rLocation.Status 401

    Write-Output "=== SUMMARY: Passed=$script:Passed Failed=$script:Failed ==="
    if ($script:Failed -gt 0) { exit 1 }
} finally {
    if ($env:E2E_LOG_DIR) {
        try {
            New-Item -ItemType Directory -Force -Path $env:E2E_LOG_DIR | Out-Null
            docker compose -p circleup-e2e-full -f $ComposeFile ps -a *> (Join-Path $env:E2E_LOG_DIR "compose-ps.txt")
            docker compose -p circleup-e2e-full -f $ComposeFile logs --no-color *> (Join-Path $env:E2E_LOG_DIR "compose-logs.txt")
        } catch {
            Write-Output "WARN | Failed to collect E2E container logs: $($_.Exception.Message)"
        }
    }
    Write-Output "=== Cleaning up isolated gateway stack (circleup-e2e-full) ==="
    docker compose -p circleup-e2e-full -f $ComposeFile down -v --remove-orphans | Out-Null
    Remove-Item Env:E2E_DB_PASSWORD -ErrorAction SilentlyContinue
    Remove-Item Env:E2E_JWT_SECRET -ErrorAction SilentlyContinue
    Remove-Item Env:E2E_OUTBOX_KEY -ErrorAction SilentlyContinue
    Remove-Item Env:E2E_MINIO_KEY -ErrorAction SilentlyContinue
    Remove-Item Env:E2E_MINIO_SECRET -ErrorAction SilentlyContinue
    Remove-Item Env:E2E_RULES_TOKEN -ErrorAction SilentlyContinue
    Remove-Item Env:E2E_CERTS_DIR -ErrorAction SilentlyContinue
    if (Test-Path -LiteralPath $certDir) { Remove-Item -LiteralPath $certDir -Recurse -Force }
}
