package com.circleup.user_service.dto;

import com.circleup.user_service.entity.FriendshipStatus;

/**
 * Friendship relationship status evaluated from the authenticated caller's perspective.
 */
public record FriendshipStatusResponseDTO(
        String userId,
        FriendshipStatus status,
        String pendingRequestId
) {
}
