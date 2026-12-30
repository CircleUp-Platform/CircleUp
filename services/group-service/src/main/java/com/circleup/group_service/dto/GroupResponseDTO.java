package com.circleup.group_service.dto;

import com.circleup.group_service.entity.GroupType;
import java.time.Instant;
import java.util.List;

/**
 * Full response body for a single group, including its member list.
 * Preserves existing fields consumed by Expense Service (groupId, members[].userId, role).
 */
public record GroupResponseDTO(
        String groupId,
        String name,
        String description,
        String createdByUserId,
        Instant createdAt,
        List<GroupMemberDTO> members,
        String status,
        Instant archivedAt,
        Instant updatedAt,
        GroupType groupType,
        String photoUrl
) {
    public GroupResponseDTO(
            String groupId,
            String name,
            String description,
            String createdByUserId,
            Instant createdAt,
            List<GroupMemberDTO> members
    ) {
        this(groupId, name, description, createdByUserId, createdAt, members, "ACTIVE", null, createdAt, GroupType.COMMON, null);
    }

    public GroupResponseDTO(
            String groupId,
            String name,
            String description,
            String createdByUserId,
            Instant createdAt,
            List<GroupMemberDTO> members,
            String status,
            Instant archivedAt,
            Instant updatedAt
    ) {
        this(groupId, name, description, createdByUserId, createdAt, members, status, archivedAt, updatedAt, GroupType.COMMON, null);
    }

    public GroupResponseDTO(
            String groupId,
            String name,
            String description,
            String createdByUserId,
            Instant createdAt,
            List<GroupMemberDTO> members,
            String status,
            Instant archivedAt,
            Instant updatedAt,
            GroupType groupType
    ) {
        this(groupId, name, description, createdByUserId, createdAt, members, status, archivedAt, updatedAt, groupType, null);
    }

    public GroupResponseDTO(
            String groupId,
            String name,
            String description,
            String createdByUserId,
            Instant createdAt,
            List<GroupMemberDTO> members,
            String status,
            Instant archivedAt,
            Instant updatedAt,
            String photoUrl
    ) {
        this(groupId, name, description, createdByUserId, createdAt, members, status, archivedAt, updatedAt, GroupType.COMMON, photoUrl);
    }
}
