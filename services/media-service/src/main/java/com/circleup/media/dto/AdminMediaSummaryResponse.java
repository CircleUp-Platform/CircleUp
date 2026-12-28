package com.circleup.media.dto;

/**
 * Aggregate platform media metadata counts and total stored bytes for Admin Oversight.
 */
public record AdminMediaSummaryResponse(
		long totalItems,
		long readyItems,
		long pendingItems,
		long failedItems,
		long imageCount,
		long videoCount,
		long totalStorageBytes
) {
}
