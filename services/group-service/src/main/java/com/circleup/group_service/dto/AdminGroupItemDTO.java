package com.circleup.group_service.dto;

import java.time.Instant;

/**
 * Safe administrative summary item for platform-wide group oversight.
 */
public record AdminGroupItemDTO(
        String groupId,
        String name,
        String description,
        String createdByUserId,
        String status,
        long memberCount,
        Instant createdAt,
        Instant updatedAt,
        Instant archivedAt
) {
}
