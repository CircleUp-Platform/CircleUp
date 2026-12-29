package com.circleup.user_service.dto;

import jakarta.validation.constraints.NotBlank;

/**
 * Request body for sending a friend request to another user by their User ID.
 */
public record SendFriendRequestDTO(
        @NotBlank(message = "recipientUserId must not be blank.")
        String recipientUserId
) {
}
