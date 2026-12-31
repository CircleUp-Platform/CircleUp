package com.circleup.group_service.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

/**
 * Request body for POST /api/groups/{groupId}/admin-transfer.
 * The outgoing admin identity is always derived from the validated JWT subject.
 */
public record AdminRoleTransferRequestDTO(
        @NotBlank(message = "targetUserId must not be blank")
        @Size(max = 255, message = "targetUserId must be at most 255 characters")
        String targetUserId
) {
}
