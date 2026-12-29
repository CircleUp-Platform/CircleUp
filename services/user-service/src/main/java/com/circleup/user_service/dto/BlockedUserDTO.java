package com.circleup.user_service.dto;

import java.time.Instant;

public record BlockedUserDTO(
        String userId,
        String fullName,
        String profileImage,
        Instant blockedAt
) {
}
