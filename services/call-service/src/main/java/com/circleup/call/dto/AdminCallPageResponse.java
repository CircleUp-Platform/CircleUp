package com.circleup.call.dto;

import org.springframework.data.domain.Page;

import java.util.List;

/**
 * Standard Admin pagination wrapper aligned with Auth, Group, Event, and Media Admin APIs.
 */
public record AdminCallPageResponse(
		List<AdminCallItemResponse> items,
		int page,
		int size,
		long totalElements,
		int totalPages,
		boolean hasNext,
		boolean hasPrevious
) {
	public static AdminCallPageResponse from(Page<AdminCallItemResponse> page) {
		return new AdminCallPageResponse(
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
