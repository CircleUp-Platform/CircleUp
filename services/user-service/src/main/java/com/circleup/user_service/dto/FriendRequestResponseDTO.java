package com.circleup.user_service.dto;

import java.time.Instant;

import com.circleup.user_service.entity.FriendRequestStatus;

/**
 * Public API projection of a friend request (never exposes the entity directly).
 */
public record FriendRequestResponseDTO(
        String requestId,
        String senderUserId,
        String receiverUserId,
        FriendRequestStatus status,
        Instant createdAt,
        Instant updatedAt,
        Instant respondedAt,
        UserSearchResultDTO counterpart
) {
}
