package com.circleup.auth.dto;

import com.circleup.auth.model.AuthAuditEventType;
import com.circleup.auth.model.AuthAuditLog;
import com.circleup.auth.model.AuthAuditOutcome;

import java.time.Instant;
import java.util.Arrays;
import java.util.List;
import java.util.Locale;
import java.util.UUID;
import java.util.stream.Collectors;

/**
 * Safe read-only projection of an auth security audit log record.
 * Excludes any sensitive key/value fragments from serialized metadata as defense-in-depth.
 */
public record AdminAuditLogResponse(
		UUID id,
		UUID userId,
		AuthAuditEventType eventType,
		AuthAuditOutcome outcome,
		Instant eventTimestamp,
		String correlationId,
		String sourceIp,
		String userAgent,
		String metadata
) {

	private static final List<String> FORBIDDEN_KEY_FRAGMENTS = List.of(
			"password", "token", "secret", "cookie", "jwt", "authorization", "hash", "credential"
	);

	public static AdminAuditLogResponse from(AuthAuditLog entry) {
		return new AdminAuditLogResponse(
				entry.getId(),
				entry.getUserId(),
				entry.getEventType(),
				entry.getOutcome(),
				entry.getEventTimestamp(),
				entry.getCorrelationId(),
				entry.getSourceIp(),
				entry.getUserAgent(),
				sanitizeMetadata(entry.getMetadata())
		);
	}

	private static String sanitizeMetadata(String rawMetadata) {
		if (rawMetadata == null || rawMetadata.isBlank()) {
			return null;
		}
		String sanitized = Arrays.stream(rawMetadata.split(";"))
				.map(String::trim)
				.filter(pair -> !pair.isEmpty())
				.filter(pair -> {
					int eqIndex = pair.indexOf('=');
					if (eqIndex <= 0) {
						return false;
					}
					String key = pair.substring(0, eqIndex).toLowerCase(Locale.ROOT);
					return FORBIDDEN_KEY_FRAGMENTS.stream().noneMatch(key::contains);
				})
				.collect(Collectors.joining(";"));
		return sanitized.isEmpty() ? null : sanitized;
	}
}
