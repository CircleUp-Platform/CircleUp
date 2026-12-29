package com.circleup.call.dto;

/**
 * Aggregate platform call session counts for Admin Oversight.
 */
public record AdminCallSummaryResponse(
		long totalCalls,
		long activeCalls,
		long endedCalls,
		long audioCalls,
		long videoCalls
) {
}
