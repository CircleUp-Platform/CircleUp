package com.circleup.location.dto;

import java.time.Instant;
import java.util.UUID;

/**
 * Request payload to start or renew a time-limited location sharing session.
 */
public record StartShareSessionRequest(
		Integer durationMinutes
) {
}
