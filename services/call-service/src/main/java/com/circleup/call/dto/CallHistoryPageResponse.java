package com.circleup.call.dto;

import java.util.List;

/**
 * Paginated response for GET /api/calls/history.
 */
public record CallHistoryPageResponse(
		List<CallHistoryItemResponse> items,
		int page,
		int size,
		long totalElements,
		boolean hasNext,
		long missedCount
) {
}
