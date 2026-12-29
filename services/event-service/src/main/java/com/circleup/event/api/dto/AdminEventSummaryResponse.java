package com.circleup.event.api.dto;

/**
 * Aggregate platform event counts for the Admin Dashboard.
 */
public record AdminEventSummaryResponse(
        long totalEvents,
        long upcomingEvents,
        long cancelledEvents
) {
}
