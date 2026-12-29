package com.circleup.call.dto;

import com.circleup.call.entity.CallType;
import jakarta.validation.constraints.NotNull;

import java.util.UUID;

public record StartCallRequest(
		UUID groupId,
		@NotNull(message = "callType is required")
		CallType callType,
		UUID eventId,
		UUID recipientUserId,
		UUID conversationId
) {
	public StartCallRequest(UUID groupId, CallType callType) {
		this(groupId, callType, null, null, null);
	}

	public StartCallRequest(UUID groupId, CallType callType, UUID eventId) {
		this(groupId, callType, eventId, null, null);
	}
}
