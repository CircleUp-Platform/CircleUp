package com.circleup.group_service.dto;

import org.springframework.data.domain.Page;

import java.util.List;

/**
 * Paginated response wrapper for administrative group listings.
 */
public record AdminGroupPageResponseDTO(
        List<AdminGroupItemDTO> items,
        int page,
        int size,
        long totalElements,
        int totalPages,
        boolean hasNext,
        boolean hasPrevious
) {
    public static AdminGroupPageResponseDTO from(Page<AdminGroupItemDTO> page) {
        return new AdminGroupPageResponseDTO(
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
