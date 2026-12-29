package com.circleup.user_service.dto;

public record FavoriteToggleResponseDTO(
        String friendUserId,
        boolean favorite
) {
}
