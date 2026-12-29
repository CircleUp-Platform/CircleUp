package com.circleup.user_service.dto;

/**
 * Boolean accepted-friendship check result between two users.
 * Never exposes pending request details.
 */
public record FriendshipCheckResponseDTO(
        String userId1,
        String userId2,
        boolean areFriends,
        String status
) {
}
