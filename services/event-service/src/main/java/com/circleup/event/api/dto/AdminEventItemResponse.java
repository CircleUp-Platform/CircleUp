package com.circleup.event.api.dto;

import com.circleup.event.domain.Event;
import com.circleup.event.domain.EventStatus;

import java.time.OffsetDateTime;
import java.util.UUID;

/**
 * Safe summary item for platform-wide administrative event listings.
 */
public record AdminEventItemResponse(
        UUID id,
        UUID groupId,
        String title,
        String location,
        OffsetDateTime startTime,
        OffsetDateTime endTime,
        OffsetDateTime rsvpDeadline,
        Integer maxAttendees,
        UUID createdByUserId,
        EventStatus status,
        OffsetDateTime createdAt,
        OffsetDateTime updatedAt
) {
    public static AdminEventItemResponse from(Event event) {
        return new AdminEventItemResponse(
                event.getId(),
                event.getGroupId(),
                event.getTitle(),
                event.getLocation(),
                event.getStartTime(),
                event.getEndTime(),
                event.getRsvpDeadline(),
                event.getMaxAttendees(),
                event.getCreatedByUserId(),
                event.getStatus(),
                event.getCreatedAt(),
                event.getUpdatedAt()
        );
    }
}
