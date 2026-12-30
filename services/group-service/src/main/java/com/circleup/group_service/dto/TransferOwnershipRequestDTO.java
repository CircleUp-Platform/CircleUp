package com.circleup.group_service.dto;

import jakarta.validation.constraints.NotBlank;

/** Request body for POST /api/groups/{groupId}/transfer-ownership. */
public record TransferOwnershipRequestDTO(
        @NotBlank(message = "newOwnerUserId must not be blank")
        String newOwnerUserId
) {
}
