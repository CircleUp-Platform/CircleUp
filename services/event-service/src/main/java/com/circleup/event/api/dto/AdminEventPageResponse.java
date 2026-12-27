package com.circleup.event.api.dto;

import org.springframework.data.domain.Page;

import java.util.List;

/**
 * Paginated wrapper for administrative event listings.
 */
public record AdminEventPageResponse(
        List<AdminEventItemResponse> items,
        int page,
        int size,
        long totalElements,
        int totalPages,
        boolean hasNext,
        boolean hasPrevious
) {
    public static AdminEventPageResponse from(Page<AdminEventItemResponse> page) {
        return new AdminEventPageResponse(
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
