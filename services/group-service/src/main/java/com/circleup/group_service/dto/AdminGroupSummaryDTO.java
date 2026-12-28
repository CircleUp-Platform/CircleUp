package com.circleup.group_service.dto;

/**
 * Aggregate platform group counts for the Admin Dashboard.
 */
public record AdminGroupSummaryDTO(
        long totalGroups,
        long activeGroups,
        long archivedGroups
) {
}
