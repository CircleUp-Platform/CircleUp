package com.circleup.user_service.dto;

import com.circleup.user_service.entity.AccountType;

/**
 * Response body returned by every User Service endpoint.
 *
 * It contains exactly the profile fields the API exposes and never the
 * JPA entity itself, so internal persistence changes cannot leak into
 * the public contract. Raw {@code dateOfBirth} is never exposed.
 */
public record UserResponseDTO(
        String userId,
        String fullName,
        String email,
        String bio,
        String profileImage,
        AccountType accountType
) {
    public UserResponseDTO(String userId, String fullName, String email, String bio, String profileImage) {
        this(userId, fullName, email, bio, profileImage, null);
    }
}
