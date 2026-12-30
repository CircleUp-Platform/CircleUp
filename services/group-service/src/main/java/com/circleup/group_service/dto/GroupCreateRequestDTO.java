package com.circleup.group_service.dto;

import com.circleup.group_service.entity.GroupType;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

/**
 * Request body for POST /api/groups.
 * Caller identity and account type are always derived from trusted backend services.
 */
public record GroupCreateRequestDTO(

        @NotBlank(message = "name must not be blank")
        @Size(max = 255, message = "name must be at most 255 characters")
        String name,

        @Size(max = 2000, message = "description must be at most 2000 characters")
        String description,

        @Size(max = 255, message = "createdByUserId must be at most 255 characters")
        String createdByUserId,

        GroupType groupType
) {
    public GroupCreateRequestDTO(String name, String description) {
        this(name, description, null, GroupType.COMMON);
    }

    public GroupCreateRequestDTO(String name, String description, String createdByUserId) {
        this(name, description, createdByUserId, GroupType.COMMON);
    }
}
