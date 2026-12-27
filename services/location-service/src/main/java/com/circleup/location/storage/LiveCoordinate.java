package com.circleup.location.storage;

import java.time.Instant;

/**
 * Ephemeral latest-known coordinate for an active sharing session.
 */
public record LiveCoordinate(
		double latitude,
		double longitude,
		double accuracyMeters,
		Instant updatedAt
) {
}
