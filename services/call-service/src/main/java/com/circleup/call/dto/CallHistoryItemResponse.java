package com.circleup.call.dto;

import com.circleup.call.entity.CallStatus;
import com.circleup.call.entity.CallType;

import java.time.Instant;
import java.util.UUID;

/**
 * Single row in the paginated merged Chats+Calls history list,
 * with server-resolved counterpart display name and avatar.
 */
public record CallHistoryItemResponse(
		UUID callId,
		UUID groupId,
		UUID conversationId,
		UUID createdByUserId,
		CallType callType,
		CallStatus status,
		String direction,
		Instant startedAt,
		Instant endedAt,
		long durationSeconds,
		UUID counterpartUserId,
		String counterpartName,
		String counterpartAvatarUrl
) {
}
