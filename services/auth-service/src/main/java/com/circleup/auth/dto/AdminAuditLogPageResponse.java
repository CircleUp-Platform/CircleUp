package com.circleup.auth.dto;

import org.springframework.data.domain.Page;

import java.util.List;

/**
 * Paginated response wrapper for administrative audit log queries.
 */
public record AdminAuditLogPageResponse(
		List<AdminAuditLogResponse> items,
		int page,
		int size,
		long totalElements,
		int totalPages,
		boolean hasNext,
		boolean hasPrevious
) {

	public static AdminAuditLogPageResponse from(Page<AdminAuditLogResponse> page) {
		return new AdminAuditLogPageResponse(
				page.getContent(),
				page.getNumber(),
				page.getSize(),
				page.getTotalElements(),
				page.getTotalPages(),
				page.hasNext(),
				page.hasPrevious()
		);
	}
}
