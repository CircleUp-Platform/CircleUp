package com.circleup.call.dto;

import com.circleup.call.entity.CallSession;
import com.circleup.call.entity.CallStatus;
import com.circleup.call.entity.CallType;

import java.time.Instant;
import java.util.UUID;

/**
 * Read-only administrative call detail projection with aggregate participant counts only.
 * Intentionally excludes roomName, LiveKit tokens/credentials, streams, and individual participant records.
 */
public record AdminCallDetailResponse(
		UUID id,
		UUID groupId,
		UUID createdByUserId,
		CallType callType,
		CallStatus status,
		Instant startedAt,
		Instant endedAt,
		UUID endedByUserId,
		Instant createdAt,
		Instant updatedAt,
		ParticipantSummary participantSummary
) {
	public record ParticipantSummary(
			long joinedCount,
			long leftCount,
			long totalCount
	) {
	}

	public static AdminCallDetailResponse from(CallSession session, ParticipantSummary summary) {
		return new AdminCallDetailResponse(
				session.getId(),
				session.getGroupId(),
				session.getCreatedByUserId(),
				session.getCallType(),
				session.getStatus(),
				session.getStartedAt(),
				session.getEndedAt(),
				session.getEndedByUserId(),
				session.getCreatedAt(),
				session.getUpdatedAt(),
				summary
		);
	}
}
