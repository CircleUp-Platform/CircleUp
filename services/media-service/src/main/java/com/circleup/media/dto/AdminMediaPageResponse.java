package com.circleup.media.dto;

import org.springframework.data.domain.Page;

import java.util.List;

/**
 * Standard Admin pagination wrapper aligned with Auth, Group, and Event Admin APIs.
 */
public record AdminMediaPageResponse(
		List<AdminMediaItemResponse> items,
		int page,
		int size,
		long totalElements,
		int totalPages,
		boolean hasNext,
		boolean hasPrevious
) {
	public static AdminMediaPageResponse from(Page<AdminMediaItemResponse> page) {
		return new AdminMediaPageResponse(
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
