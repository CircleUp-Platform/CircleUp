package com.circleup.group_service.dto;

import com.circleup.group_service.entity.GroupType;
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
        GroupType groupType,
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
        this(groupId, name, description, createdByUserId, createdAt, status, archivedAt, updatedAt, GroupType.COMMON, null);
    }

    public GroupSummaryDTO(
            String groupId,
            String name,
            String description,
            String createdByUserId,
            Instant createdAt,
            String status,
            Instant archivedAt,
            Instant updatedAt,
            GroupType groupType
    ) {
        this(groupId, name, description, createdByUserId, createdAt, status, archivedAt, updatedAt, groupType, null);
    }

    public GroupSummaryDTO(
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
        this(groupId, name, description, createdByUserId, createdAt, status, archivedAt, updatedAt, GroupType.COMMON, photoUrl);
    }
}
