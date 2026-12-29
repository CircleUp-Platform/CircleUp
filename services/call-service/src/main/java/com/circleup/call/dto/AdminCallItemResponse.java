package com.circleup.call.dto;

import com.circleup.call.entity.CallSession;
import com.circleup.call.entity.CallStatus;
import com.circleup.call.entity.CallType;

import java.time.Instant;
import java.util.UUID;

/**
 * Safe read-only administrative summary item for a call session.
 * Intentionally excludes roomName, LiveKit credentials/tokens, streams, and individual participant rows.
 */
public record AdminCallItemResponse(
		UUID id,
		UUID groupId,
		UUID createdByUserId,
		CallType callType,
		CallStatus status,
		Instant startedAt,
		Instant endedAt,
		UUID endedByUserId,
		Instant createdAt,
		Instant updatedAt
) {
	public static AdminCallItemResponse from(CallSession session) {
		return new AdminCallItemResponse(
				session.getId(),
				session.getGroupId(),
				session.getCreatedByUserId(),
				session.getCallType(),
				session.getStatus(),
				session.getStartedAt(),
				session.getEndedAt(),
				session.getEndedByUserId(),
				session.getCreatedAt(),
				session.getUpdatedAt()
		);
	}
}
