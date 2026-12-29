# CircleUp User Service

Owns user profiles (`user_service.users`), user directory search, friend requests (`user_service.friend_requests`), and normalized mutual friendships (`user_service.friendships`).

- **HTTP port:** `8081` (Bearer JWT resource server; HS256 + Valkey token-version validation)
- **Internal gRPC port:** `9091` (TLS 1.2/1.3 + mandatory mTLS; plaintext forbidden in `prod`)
- **Database schema:** `user_service` (Flyway-managed; Hibernate `ddl-auto=validate`)

---

## 1. Friends & Friend Request Feature Overview

Allows authenticated users to manage explicit, mutual friendships:
- Send, list (received/sent), accept, reject, and cancel friend requests.
- View accepted friends, check friendship status (`NONE`, `REQUEST_SENT`, `REQUEST_RECEIVED`, `FRIENDS`), perform boolean accepted-friendship checks, and unfriend.
- Provides a fail-closed, mTLS-authenticated internal gRPC RPC (`CheckFriendship`) for `group-service` and `chat-service`.
- Friendship is **never** created automatically from shared group membership.

---

## 2. Database Migration (`V3__create_friends_tables.sql`)

Schema: `user_service` (no cross-service foreign keys; additive only).

- **`user_service.friend_requests`**
  - `request_id VARCHAR(36) PRIMARY KEY`
  - `sender_user_id VARCHAR(255) NOT NULL` (FK -> `user_service.users.user_id ON DELETE CASCADE`)
  - `receiver_user_id VARCHAR(255) NOT NULL` (FK -> `user_service.users.user_id ON DELETE CASCADE`)
  - `status VARCHAR(20) NOT NULL` (`PENDING`, `ACCEPTED`, `REJECTED`, `CANCELLED`)
  - `created_at`, `updated_at`, `responded_at` (`TIMESTAMPTZ`)
  - `CHECK (sender_user_id <> receiver_user_id)`
  - Partial unique index `uq_friend_requests_pending_pair` on `(LEAST(sender_user_id, receiver_user_id), GREATEST(sender_user_id, receiver_user_id)) WHERE status = 'PENDING'` — prevents duplicate same-direction and simultaneous reverse-direction pending requests.
- **`user_service.friendships`**
  - `user_low_id VARCHAR(255) NOT NULL`, `user_high_id VARCHAR(255) NOT NULL` (composite PK, `CHECK (user_low_id < user_high_id)`)
  - `source_request_id VARCHAR(36) NOT NULL UNIQUE` (FK -> `user_service.friend_requests.request_id`) — guarantees an accepted friendship originates from a valid accepted request.
  - `created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP`
  - Indexes on `user_low_id` and `user_high_id` for fast friend list queries.

---

## 3. Friend Request Lifecycle

1. `POST /api/users/friends/requests` creates a `PENDING` request.
   - Self-request → `400 BAD_REQUEST`
   - Recipient missing → `404 USER_NOT_FOUND`
   - Already friends → `409 ALREADY_FRIENDS`
   - Same-direction pending request exists → `409 FRIEND_REQUEST_ALREADY_EXISTS`
   - Reverse-direction pending request exists (B → A when A requests B) → `409 FRIEND_REQUEST_ALREADY_RECEIVED` (prompts caller to accept the existing request; never silently auto-accepts or duplicates)
2. **Accept** (`POST .../accept`): Recipient only (`403` otherwise); locked with `PESSIMISTIC_WRITE`; sets `ACCEPTED` and inserts canonical `(low, high)` row in `user_service.friendships`.
3. **Reject** (`POST .../reject`): Recipient only (`403` otherwise); sets `REJECTED`. No friendship created.
4. **Cancel** (`DELETE .../requests/{requestId}`): Sender only (`403` otherwise); sets `CANCELLED`. No friendship created.
5. **Unfriend** (`DELETE /api/users/friends/{userId}`): Deletes the canonical row, removing friendship for both users.

---

## 4. Friendship Status Definitions

Evaluated from the authenticated caller's perspective:

| Status | Meaning |
|---|---|
| `NONE` | No pending request or accepted friendship (also returned for self-check) |
| `REQUEST_SENT` | Caller has a `PENDING` outgoing request to target user |
| `REQUEST_RECEIVED` | Target user has a `PENDING` incoming request to caller |
| `FRIENDS` | Accepted mutual friendship exists |

---

## 5. Existing User Search API (Reused)

No duplicate search endpoint was added. Existing endpoints in `UserController`:

- `GET /api/users/search?q={query}&limit={1..20}` (JWT required) — searches by exact User ID (case-insensitive), full name, or email excluding the caller; returns `List<UserSearchResultDTO>` (`userId`, `fullName`, `email`, `profileImage`).
- `GET /api/users/{userId}` (JWT required) — direct lookup by User ID; returns `UserResponseDTO` (`userId`, `fullName`, `email`, `bio`, `profileImage`; never exposes `dateOfBirth` or auth fields).
- `POST /api/users/batch` (JWT required) — batch lookup up to 100 User IDs; returns `List<UserSearchResultDTO>`.

---

## 6. Friends REST API (All require valid Bearer JWT)

Caller identity is always derived solely from the verified JWT `sub` claim.

| Method | Path | Success | Description |
|---|---|---|---|
| `POST` | `/api/users/friends/requests` | `201` | Send friend request (`{ "recipientUserId": "<uuid>" }`) |
| `GET` | `/api/users/friends/requests/received?page=0&size=20` | `200` | List incoming `PENDING` requests |
| `GET` | `/api/users/friends/requests/sent?page=0&size=20` | `200` | List outgoing `PENDING` requests |
| `POST` | `/api/users/friends/requests/{requestId}/accept` | `200` | Accept received `PENDING` request |
| `POST` | `/api/users/friends/requests/{requestId}/reject` | `200` | Reject received `PENDING` request |
| `DELETE` | `/api/users/friends/requests/{requestId}` | `204` | Cancel outgoing `PENDING` request |
| `GET` | `/api/users/friends?page=0&size=20` | `200` | List accepted friends |
| `GET` | `/api/users/friends/{userId}/status` | `200` | Status relative to caller (`NONE`, `REQUEST_SENT`, `REQUEST_RECEIVED`, `FRIENDS`) |
| `GET` | `/api/users/friends/{userId}/check` | `200` | Accepted-friendship boolean check (never leaks pending request info) |
| `DELETE` | `/api/users/friends/{userId}` | `204` | Unfriend an accepted friend |

Pagination limits: `page >= 0`, `1 <= size <= 50`.

### Example Payloads

**Send Request (`POST /api/users/friends/requests`):**
```json
{ "recipientUserId": "22222222-2222-2222-2222-222222222222" }
```
**Response (`201 Created`):**
```json
{
  "requestId": "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
  "senderUserId": "11111111-1111-1111-1111-111111111111",
  "receiverUserId": "22222222-2222-2222-2222-222222222222",
  "status": "PENDING",
  "createdAt": "2026-12-29T07:00:00Z",
  "updatedAt": "2026-12-29T07:00:00Z",
  "respondedAt": null,
  "counterpart": {
    "userId": "22222222-2222-2222-2222-222222222222",
    "fullName": "Bob Example",
    "email": "bob@example.com",
    "profileImage": null
  }
}
```

**Status (`GET /api/users/friends/{userId}/status`):**
```json
{ "userId": "22222222-2222-2222-2222-222222222222", "status": "REQUEST_SENT", "pendingRequestId": "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa" }
```

**Check (`GET /api/users/friends/{userId}/check`):**
```json
{ "userId1": "11111111-1111-1111-1111-111111111111", "userId2": "22222222-2222-2222-2222-222222222222", "areFriends": false, "status": "NONE" }
```

---

## 7. Error Responses

Uses the standard `ErrorResponse` JSON envelope:

| HTTP | Code | Cause |
|---|---|---|
| `400` | `VALIDATION_ERROR` / `BAD_REQUEST` | Invalid UUID, blank body field, self-request, invalid pagination |
| `401` | *(Filter-chain envelope)* | Missing, invalid, or revoked Bearer JWT |
| `403` | `FORBIDDEN` | Non-recipient accepting/rejecting, or non-sender cancelling |
| `404` | `USER_NOT_FOUND` / `FRIEND_REQUEST_NOT_FOUND` / `FRIENDSHIP_NOT_FOUND` | Target user, request, or friendship does not exist |
| `409` | `ALREADY_FRIENDS` / `FRIEND_REQUEST_ALREADY_EXISTS` / `FRIEND_REQUEST_ALREADY_RECEIVED` / `FRIEND_REQUEST_NOT_PENDING` | State conflict or concurrent duplicate |

---

## 8. Internal Service-to-Service Friendship Check (gRPC + mTLS)

In accordance with CircleUp's internal communication standard (backend→backend uses **gRPC + mTLS**, never unencrypted internal REST), friendship verification is exposed on `UserService` port `9091`.

Canonical contract: `contracts/proto/circleup/user/v1/user_service.proto` (synced 3/3 across `user-service`, `auth-service`, `group-service`).

```protobuf
rpc CheckFriendship(FriendshipCheckRequest) returns (FriendshipCheckResponse);

message FriendshipCheckRequest {
  string user_id_1 = 1;
  string user_id_2 = 2;
}

message FriendshipCheckResponse {
  string user_id_1 = 1;
  string user_id_2 = 2;
  bool are_friends = 3;
  string status = 4; // "FRIENDS" or "NONE" only (never leaks pending requests)
}
```

- **Authorized mTLS client identities:** `circleup.grpc.server.allowed-friendship-clients` (`GRPC_ALLOWED_FRIENDSHIP_CLIENTS`, default: `circleup-group,circleup-chat`).
- **Unauthorized clients / missing cert / untrusted CA:** rejected with `PERMISSION_DENIED` or `UNAUTHENTICATED`.
- **Fail-closed:** returns `Status.UNAVAILABLE` if verification cannot complete; returns `are_friends=false, status="NONE"` for `NONE`, `REQUEST_SENT`, `REQUEST_RECEIVED`, and self-checks.

---

## 9. Integration Instructions

### Chat Service (not modified in this task)
- Issue a client mTLS certificate with SAN `DNS:circleup-chat` (and ensure `circleup-chat` is in `GRPC_ALLOWED_FRIENDSHIP_CLIENTS`).
- Before creating or accessing a **direct** conversation between `userA` and `userB`, call `UserService/CheckFriendship(userA, userB)` and deny if `are_friends == false` or on gRPC error (fail closed).
- Group conversations continue to enforce **group membership authorization** independently of friendship.

### Group Service (not modified in this task)
- `circleup-group` is already allowlisted in `GRPC_ALLOWED_FRIENDSHIP_CLIENTS` default.
- On group invitation, call `UserService/CheckFriendship(inviterUserId, inviteeUserId)` for **each** invitee individually.
- Allow an inviter who is friends with User A and User B to invite both independently; do **not** require A and B to be friends with each other.

---

## 10. Test & Live Verification Results

- **Maven verify (`./mvnw.cmd -B verify`):** `BUILD SUCCESS` — `134` tests run, `0` failures, `0` errors, `7` skipped (expected DB integration tests).
- **JaCoCo (`check-coverage`):** `All coverage checks have been met.` (49 classes analyzed, >= 70% line coverage).
- **Over-the-wire Netty mTLS integration tests:** Verified `CheckFriendship` allows `circleup-group` and `circleup-chat` (and denies `circleup-chat` on directory/sync RPCs), denies `circleup-auth` and `circleup-expense`, rejects missing/untrusted client certs, and negotiates TLS 1.2 & TLS 1.3.
- **Canonical `user_service.proto` parity:** `3/3` OK (`user-service`, `auth-service`, `group-service`).
- **Live PostgreSQL Flyway migration:** Applied `V3__create_friends_tables.sql` (`user_service` schema now at `v3`, execution time `2.694s`).
- **Live Gateway probes:** `GET /health` -> `200`, unauthenticated `GET /api/users/friends` -> `401`, unauthenticated `GET /api/users/search?q=ab` -> `401`.
- **Docker runtime:** `circleup-user` restored to default `SPRING_FLYWAY_ENABLED=false` runtime and passing Hibernate `ddl-auto=validate` against `v3`; gRPC server started on port `9091 (tls=true)`.

## 11. Known Limitations & Dependencies

- `chat-service` client-side integration is intentionally excluded from this task. A `chat-client.crt`/`.key` with SAN `DNS:circleup-chat` does not yet exist in `infrastructure/certs/generated/` and must be issued before Chat Service connects to `user-service:9091`.
- `group-service` client-side invocation of `CheckFriendship` on group invitations is intentionally excluded from this task (`circleup-group` is already allowlisted).
- Optional real-time notifications on friend request events are not yet wired.
