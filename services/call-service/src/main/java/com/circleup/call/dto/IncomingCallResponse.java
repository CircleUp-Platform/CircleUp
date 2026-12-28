package com.circleup.call.dto;

import com.circleup.call.entity.CallType;

import java.time.Instant;
import java.util.UUID;

/**
 * Safe incoming-call payload for SSE signaling and reconnect recovery.
 * Intentionally excludes LiveKit tokens, API secrets, and room names.
 */
public record IncomingCallResponse(
		UUID callId,
		UUID groupId,
		String groupName,
		UUID callerUserId,
		CallType callType,
		Instant startedAt,
		Instant ringExpiresAt
) {
}
