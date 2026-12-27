package com.circleup.location.dto;

import java.time.Instant;
import java.util.UUID;

/**
 * WebSocket broadcast payload published to /topic/groups.{groupId}.location.
 */
public record LocationBroadcastEvent(
		String eventType,
		UUID groupId,
		UUID userId,
		Double latitude,
		Double longitude,
		Double accuracyMeters,
		Instant timestamp,
		Instant expiresAt
) {
	public static final String TYPE_UPDATED = "LOCATION_UPDATED";
	public static final String TYPE_STOPPED = "SESSION_STOPPED";
	public static final String TYPE_EXPIRED = "SESSION_EXPIRED";
}
