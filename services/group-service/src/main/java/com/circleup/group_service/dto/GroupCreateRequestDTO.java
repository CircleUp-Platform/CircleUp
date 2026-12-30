package com.circleup.group_service.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

/**
 * Request body for POST /api/groups.
 * Caller identity is always derived from the validated JWT subject; createdByUserId is ignored if supplied.
 */
public record GroupCreateRequestDTO(

        @NotBlank(message = "name must not be blank")
        @Size(max = 255, message = "name must be at most 255 characters")
        String name,

        @Size(max = 2000, message = "description must be at most 2000 characters")
        String description,

        @Size(max = 255, message = "createdByUserId must be at most 255 characters")
        String createdByUserId,

        @Size(max = 512, message = "photoUrl must be at most 512 characters")
        String photoUrl
) {
    public GroupCreateRequestDTO(String name, String description) {
        this(name, description, null, null);
    }

    public GroupCreateRequestDTO(String name, String description, String createdByUserId) {
        this(name, description, createdByUserId, null);
    }
}
