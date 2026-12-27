package com.circleup.location.dto;

import java.time.Instant;
import java.util.UUID;

public record LiveMemberLocationResponse(
		UUID groupId,
		UUID userId,
		double latitude,
		double longitude,
		double accuracyMeters,
		Instant updatedAt,
		Instant expiresAt
) {
}
