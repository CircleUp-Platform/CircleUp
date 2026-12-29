package com.circleup.user_service.dto;

import java.time.Instant;

/**
 * Response for a generated or listed friend invite link.
 * {@code token} is only populated when the link is first created (never persisted in plaintext).
 */
public record FriendInviteLinkDTO(
        String inviteId,
        String token,
        Instant expiresAt,
        boolean revoked,
        Instant createdAt
) {
}
