package com.circleup.event.api.dto;

import com.circleup.event.domain.EventReminder;
import com.circleup.event.domain.EventReminderStatus;

import java.time.OffsetDateTime;
import java.util.UUID;

/**
 * Member-safe reminder schedule summary (never exposes recipient lists or internal error stacks).
 */
public record EventReminderResponse(
        UUID id,
        UUID eventId,
        int offsetMinutes,
        OffsetDateTime scheduledFor,
        EventReminderStatus status,
        OffsetDateTime sentAt
) {
    public static EventReminderResponse from(EventReminder r) {
        return new EventReminderResponse(
                r.getId(),
                r.getEventId(),
                r.getOffsetMinutes(),
                r.getScheduledFor(),
                r.getStatus(),
                r.getSentAt()
        );
    }
}
