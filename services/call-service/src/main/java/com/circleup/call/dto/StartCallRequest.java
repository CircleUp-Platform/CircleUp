package com.circleup.call.dto;

import com.circleup.call.entity.CallType;
import jakarta.validation.constraints.NotNull;

import java.util.UUID;

public record StartCallRequest(
		@NotNull(message = "groupId is required")
		UUID groupId,
		@NotNull(message = "callType is required")
		CallType callType,
		UUID eventId
) {
	public StartCallRequest(UUID groupId, CallType callType) {
		this(groupId, callType, null);
	}
}
