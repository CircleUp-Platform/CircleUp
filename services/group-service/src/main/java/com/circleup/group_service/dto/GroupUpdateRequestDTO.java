package com.circleup.group_service.dto;

import jakarta.validation.constraints.Size;

/**
 * Request body for PUT /api/groups/{groupId}.
 * Caller identity is always derived from the validated JWT subject; requestingUserId is ignored if supplied.
 */
public record GroupUpdateRequestDTO(

        @Size(max = 255, message = "name must be at most 255 characters")
        String name,

        @Size(max = 2000, message = "description must be at most 2000 characters")
        String description,

        String requestingUserId,

        @Size(max = 512, message = "photoUrl must be at most 512 characters")
        String photoUrl
) {
    public GroupUpdateRequestDTO(String name, String description) {
        this(name, description, null, null);
    }

    public GroupUpdateRequestDTO(String name, String description, String requestingUserId) {
        this(name, description, requestingUserId, null);
    }
}
