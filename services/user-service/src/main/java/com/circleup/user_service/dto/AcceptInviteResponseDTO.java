package com.circleup.user_service.dto;

public record AcceptInviteResponseDTO(
        String inviterUserId,
        String inviterFullName,
        String status,
        String requestId
) {
}
