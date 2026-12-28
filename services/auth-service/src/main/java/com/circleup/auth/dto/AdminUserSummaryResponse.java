package com.circleup.auth.dto;

/**
 * Aggregate account counts for the Admin Dashboard.
 * Contains no PII or sensitive account fields.
 */
public record AdminUserSummaryResponse(
		long totalUsers,
		long enabledUsers,
		long disabledUsers,
		long adminUsers
) {
}
