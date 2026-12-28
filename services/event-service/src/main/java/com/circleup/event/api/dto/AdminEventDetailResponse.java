package com.circleup.event.api.dto;

import com.circleup.event.domain.Event;
import com.circleup.event.domain.EventStatus;

import java.time.OffsetDateTime;
import java.util.UUID;

/**
 * Read-only event detail projection for ROLE_ADMIN callers, including aggregate RSVP counts
 * without exposing individual RSVP records.
 */
public record AdminEventDetailResponse(
        UUID id,
        UUID groupId,
        String title,
        String description,
        String location,
        OffsetDateTime startTime,
        OffsetDateTime endTime,
        OffsetDateTime rsvpDeadline,
        Integer maxAttendees,
        UUID createdByUserId,
        EventStatus status,
        OffsetDateTime createdAt,
        OffsetDateTime updatedAt,
        RsvpSummary rsvpSummary
) {
    public record RsvpSummary(
            long goingCount,
            long maybeCount,
            long notGoingCount,
            long totalCount
    ) {
    }

    public static AdminEventDetailResponse from(Event event, RsvpSummary summary) {
        return new AdminEventDetailResponse(
                event.getId(),
                event.getGroupId(),
                event.getTitle(),
                event.getDescription(),
                event.getLocation(),
                event.getStartTime(),
                event.getEndTime(),
                event.getRsvpDeadline(),
                event.getMaxAttendees(),
                event.getCreatedByUserId(),
                event.getStatus(),
                event.getCreatedAt(),
                event.getUpdatedAt(),
                summary
        );
    }
}
