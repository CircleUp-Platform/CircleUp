package com.circleup.group_service.dto;

import java.time.Instant;

/** Lightweight response body used when listing several groups. */
public record GroupSummaryDTO(
        String groupId,
        String name,
        String description,
        String createdByUserId,
        Instant createdAt,
        String status,
        Instant archivedAt,
        Instant updatedAt,
        String photoUrl
) {
    public GroupSummaryDTO(
            String groupId,
            String name,
            String description,
            String createdByUserId,
            Instant createdAt,
            String status,
            Instant archivedAt,
            Instant updatedAt
    ) {
        this(groupId, name, description, createdByUserId, createdAt, status, archivedAt, updatedAt, null);
    }
}
