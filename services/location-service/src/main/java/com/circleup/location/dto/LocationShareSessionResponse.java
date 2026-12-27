package com.circleup.location.dto;

import com.circleup.location.entity.ShareSessionStatus;

import java.time.Instant;
import java.util.UUID;

public record LocationShareSessionResponse(
		UUID sessionId,
		UUID groupId,
		UUID userId,
		ShareSessionStatus status,
		Instant startedAt,
		Instant expiresAt,
		Instant stoppedAt
) {
}
