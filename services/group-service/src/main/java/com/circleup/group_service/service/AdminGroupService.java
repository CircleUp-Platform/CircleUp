package com.circleup.group_service.service;

import com.circleup.group_service.dto.AdminGroupItemDTO;
import com.circleup.group_service.dto.AdminGroupPageResponseDTO;
import com.circleup.group_service.dto.AdminGroupSummaryDTO;
import com.circleup.group_service.dto.GroupMemberDTO;
import com.circleup.group_service.dto.GroupResponseDTO;
import com.circleup.group_service.entity.Group;
import com.circleup.group_service.entity.GroupMembership;
import com.circleup.group_service.exception.GroupNotFoundException;
import com.circleup.group_service.exception.GroupOperationForbiddenException;
import com.circleup.group_service.repository.GroupMembershipRepository;
import com.circleup.group_service.repository.GroupRepository;
import jakarta.persistence.criteria.Predicate;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Sort;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * Read-only platform-wide group oversight service for ROLE_ADMIN callers.
 * Does not require group membership; enforces admin authorization at the service boundary.
 */
@Service
public class AdminGroupService {

    public static final int MAX_PAGE_SIZE = 100;
    public static final String STATUS_ACTIVE = "ACTIVE";
    public static final String STATUS_ARCHIVED = "ARCHIVED";

    private final GroupRepository groupRepository;
    private final GroupMembershipRepository membershipRepository;

    public AdminGroupService(
            GroupRepository groupRepository,
            GroupMembershipRepository membershipRepository
    ) {
        this.groupRepository = groupRepository;
        this.membershipRepository = membershipRepository;
    }

    @Transactional(readOnly = true)
    public AdminGroupPageResponseDTO listGroups(
            boolean isAdmin,
            String search,
            String status,
            int page,
            int size,
            String sortDirection
    ) {
        requireAdmin(isAdmin);
        validatePagination(page, size);
        Sort.Direction direction = parseSortDirection(sortDirection);
        String normalizedStatus = parseOptionalStatus(status);
        String sanitizedSearch = sanitizeSearch(search);

        Pageable pageable = PageRequest.of(page, size, Sort.by(direction, "createdAt"));
        Specification<Group> spec = buildSpecification(sanitizedSearch, normalizedStatus);
        Page<Group> groupPage = groupRepository.findAll(spec, pageable);

        Map<String, Long> memberCounts = loadMemberCounts(groupPage.getContent());
        List<AdminGroupItemDTO> items = groupPage.getContent().stream()
                .map(group -> new AdminGroupItemDTO(
                        group.getGroupId(),
                        group.getName(),
                        group.getDescription(),
                        group.getCreatedByUserId(),
                        group.getStatus(),
                        memberCounts.getOrDefault(group.getGroupId(), 0L),
                        group.getCreatedAt(),
                        group.getUpdatedAt(),
                        group.getArchivedAt()
                ))
                .toList();

        return AdminGroupPageResponseDTO.from(new PageImpl<>(items, pageable, groupPage.getTotalElements()));
    }

    @Transactional(readOnly = true)
    public GroupResponseDTO getGroupById(boolean isAdmin, String groupId) {
        requireAdmin(isAdmin);
        Group group = groupRepository.findById(groupId)
                .orElseThrow(() -> new GroupNotFoundException(groupId));

        List<GroupMemberDTO> members = membershipRepository.findByGroupId(groupId).stream()
                .map(AdminGroupService::toMemberDto)
                .toList();

        return new GroupResponseDTO(
                group.getGroupId(),
                group.getName(),
                group.getDescription(),
                group.getCreatedByUserId(),
                group.getCreatedAt(),
                members,
                group.getStatus(),
                group.getArchivedAt(),
                group.getUpdatedAt()
        );
    }

    @Transactional(readOnly = true)
    public AdminGroupSummaryDTO getGroupSummary(boolean isAdmin) {
        requireAdmin(isAdmin);
        long total = groupRepository.count();
        long active = groupRepository.countByStatus(STATUS_ACTIVE);
        long archived = groupRepository.countByStatus(STATUS_ARCHIVED);
        return new AdminGroupSummaryDTO(total, active, archived);
    }

    private Map<String, Long> loadMemberCounts(List<Group> groups) {
        if (groups.isEmpty()) {
            return Map.of();
        }
        List<String> groupIds = groups.stream().map(Group::getGroupId).toList();
        Map<String, Long> counts = new HashMap<>();
        for (Object[] row : membershipRepository.countMembersByGroupIds(groupIds)) {
            counts.put((String) row[0], ((Number) row[1]).longValue());
        }
        return counts;
    }

    private static GroupMemberDTO toMemberDto(GroupMembership membership) {
        return new GroupMemberDTO(
                membership.getUserId(),
                membership.getRole(),
                membership.getCreatedAt()
        );
    }

    private static Specification<Group> buildSpecification(String search, String status) {
        return (root, query, cb) -> {
            List<Predicate> predicates = new ArrayList<>();
            if (search != null) {
                predicates.add(cb.like(cb.lower(root.get("name")), "%" + search.toLowerCase(Locale.ROOT) + "%"));
            }
            if (status != null) {
                predicates.add(cb.equal(root.get("status"), status));
            }
            return cb.and(predicates.toArray(new Predicate[0]));
        };
    }

    private static void requireAdmin(boolean isAdmin) {
        if (!isAdmin) {
            throw new GroupOperationForbiddenException("Administrator privileges are required.");
        }
    }

    private static void validatePagination(int page, int size) {
        if (page < 0) {
            throw new IllegalArgumentException("page must be zero or greater.");
        }
        if (size < 1 || size > MAX_PAGE_SIZE) {
            throw new IllegalArgumentException("size must be between 1 and " + MAX_PAGE_SIZE + ".");
        }
    }

    private static Sort.Direction parseSortDirection(String sortDirection) {
        if (sortDirection == null || sortDirection.isBlank()) {
            return Sort.Direction.DESC;
        }
        return switch (sortDirection.trim().toLowerCase(Locale.ROOT)) {
            case "asc" -> Sort.Direction.ASC;
            case "desc" -> Sort.Direction.DESC;
            default -> throw new IllegalArgumentException("sort must be 'asc' or 'desc'.");
        };
    }

    private static String parseOptionalStatus(String raw) {
        if (raw == null || raw.isBlank()) {
            return null;
        }
        String normalized = raw.trim().toUpperCase(Locale.ROOT);
        if (!STATUS_ACTIVE.equals(normalized) && !STATUS_ARCHIVED.equals(normalized)) {
            throw new IllegalArgumentException("status must be 'ACTIVE' or 'ARCHIVED'.");
        }
        return normalized;
    }

    private static String sanitizeSearch(String raw) {
        if (raw == null || raw.isBlank()) {
            return null;
        }
        String trimmed = raw.trim();
        return trimmed.length() > 120 ? trimmed.substring(0, 120) : trimmed;
    }
}
