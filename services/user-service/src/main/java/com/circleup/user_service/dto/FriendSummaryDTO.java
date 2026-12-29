package com.circleup.user_service.dto;

import java.time.Instant;

/**
 * Public projection of an accepted mutual friend for the authenticated user.
 */
public record FriendSummaryDTO(
        String userId,
        String fullName,
        String email,
        String profileImage,
        Instant friendsSince
) {
}
