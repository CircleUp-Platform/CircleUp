package com.circleup.event.service;

import com.circleup.event.api.dto.AdminEventDetailResponse;
import com.circleup.event.api.dto.AdminEventItemResponse;
import com.circleup.event.api.dto.AdminEventPageResponse;
import com.circleup.event.api.dto.AdminEventSummaryResponse;
import com.circleup.event.domain.Event;
import com.circleup.event.domain.EventStatus;
import com.circleup.event.domain.RsvpStatus;
import com.circleup.event.repository.EventRepository;
import com.circleup.event.repository.EventRsvpRepository;
import jakarta.persistence.criteria.Predicate;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Sort;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.UUID;

/**
 * Read-only platform-wide event oversight service for ROLE_ADMIN callers.
 * Does not require group membership; enforces admin authorization at the service boundary.
 */
@Service
public class AdminEventService {

    public static final int MAX_PAGE_SIZE = 100;

    private final EventRepository eventRepository;
    private final EventRsvpRepository eventRsvpRepository;

    public AdminEventService(
            EventRepository eventRepository,
            EventRsvpRepository eventRsvpRepository
    ) {
        this.eventRepository = eventRepository;
        this.eventRsvpRepository = eventRsvpRepository;
    }

    @Transactional(readOnly = true)
    public AdminEventPageResponse listEvents(
            boolean isAdmin,
            String groupIdRaw,
            String statusRaw,
            String search,
            String fromRaw,
            String toRaw,
            int page,
            int size,
            String sortDirection
    ) {
        requireAdmin(isAdmin);
        validatePagination(page, size);
        Sort.Direction direction = parseSortDirection(sortDirection);
        UUID groupId = parseOptionalUuid(groupIdRaw, "groupId");
        EventStatus status = parseOptionalStatus(statusRaw);
        String sanitizedSearch = sanitizeSearch(search);
        OffsetDateTime from = parseOptionalDateTime(fromRaw, "from");
        OffsetDateTime to = parseOptionalDateTime(toRaw, "to");

        if (from != null && to != null && from.isAfter(to)) {
            throw new EventRuleException("'from' timestamp must not be after 'to' timestamp.");
        }

        Pageable pageable = PageRequest.of(page, size, Sort.by(direction, "startTime"));
        Specification<Event> spec = buildSpecification(groupId, status, sanitizedSearch, from, to);
        Page<AdminEventItemResponse> result = eventRepository.findAll(spec, pageable)
                .map(AdminEventItemResponse::from);
        return AdminEventPageResponse.from(result);
    }

    @Transactional(readOnly = true)
    public AdminEventDetailResponse getEventById(boolean isAdmin, UUID eventId) {
        requireAdmin(isAdmin);
        Event event = eventRepository.findById(eventId)
                .orElseThrow(() -> new EventNotFoundException("Event not found."));

        long going = eventRsvpRepository.countByEventIdAndStatus(eventId, RsvpStatus.GOING);
        long maybe = eventRsvpRepository.countByEventIdAndStatus(eventId, RsvpStatus.MAYBE);
        long notGoing = eventRsvpRepository.countByEventIdAndStatus(eventId, RsvpStatus.NOT_GOING);
        AdminEventDetailResponse.RsvpSummary summary = new AdminEventDetailResponse.RsvpSummary(
                going,
                maybe,
                notGoing,
                going + maybe + notGoing
        );
        return AdminEventDetailResponse.from(event, summary);
    }

    @Transactional(readOnly = true)
    public AdminEventSummaryResponse getEventSummary(boolean isAdmin) {
        requireAdmin(isAdmin);
        long total = eventRepository.count();
        long upcoming = eventRepository.countByStatusAndStartTimeGreaterThanEqual(
                EventStatus.SCHEDULED,
                OffsetDateTime.now(ZoneOffset.UTC)
        );
        long cancelled = eventRepository.countByStatus(EventStatus.CANCELLED);
        return new AdminEventSummaryResponse(total, upcoming, cancelled);
    }

    private static Specification<Event> buildSpecification(
            UUID groupId,
            EventStatus status,
            String search,
            OffsetDateTime from,
            OffsetDateTime to
    ) {
        return (root, query, cb) -> {
            List<Predicate> predicates = new ArrayList<>();
            if (groupId != null) {
                predicates.add(cb.equal(root.get("groupId"), groupId));
            }
            if (status != null) {
                predicates.add(cb.equal(root.get("status"), status));
            }
            if (search != null) {
                predicates.add(cb.like(cb.lower(root.get("title")), "%" + search.toLowerCase(Locale.ROOT) + "%"));
            }
            if (from != null) {
                predicates.add(cb.greaterThanOrEqualTo(root.get("startTime"), from));
            }
            if (to != null) {
                predicates.add(cb.lessThanOrEqualTo(root.get("startTime"), to));
            }
            return cb.and(predicates.toArray(new Predicate[0]));
        };
    }

    private static void requireAdmin(boolean isAdmin) {
        if (!isAdmin) {
            throw new EventAccessDeniedException("Administrator privileges are required.");
        }
    }

    private static void validatePagination(int page, int size) {
        if (page < 0) {
            throw new EventRuleException("page must be zero or greater.");
        }
        if (size < 1 || size > MAX_PAGE_SIZE) {
            throw new EventRuleException("size must be between 1 and " + MAX_PAGE_SIZE + ".");
        }
    }

    private static Sort.Direction parseSortDirection(String sortDirection) {
        if (sortDirection == null || sortDirection.isBlank()) {
            return Sort.Direction.DESC;
        }
        return switch (sortDirection.trim().toLowerCase(Locale.ROOT)) {
            case "asc" -> Sort.Direction.ASC;
            case "desc" -> Sort.Direction.DESC;
            default -> throw new EventRuleException("sort must be 'asc' or 'desc'.");
        };
    }

    private static EventStatus parseOptionalStatus(String raw) {
        if (raw == null || raw.isBlank()) {
            return null;
        }
        try {
            return EventStatus.valueOf(raw.trim().toUpperCase(Locale.ROOT));
        } catch (IllegalArgumentException ex) {
            throw new EventRuleException("status must be 'SCHEDULED' or 'CANCELLED'.");
        }
    }

    private static UUID parseOptionalUuid(String raw, String fieldName) {
        if (raw == null || raw.isBlank()) {
            return null;
        }
        try {
            return UUID.fromString(raw.trim());
        } catch (IllegalArgumentException ex) {
            throw new EventRuleException(fieldName + " must be a valid UUID.");
        }
    }

    private static OffsetDateTime parseOptionalDateTime(String raw, String fieldName) {
        if (raw == null || raw.isBlank()) {
            return null;
        }
        String trimmed = raw.trim();
        try {
            return OffsetDateTime.parse(trimmed);
        } catch (DateTimeParseException ex) {
            try {
                return Instant.parse(trimmed).atOffset(ZoneOffset.UTC);
            } catch (DateTimeParseException inner) {
                throw new EventRuleException(fieldName + " must be a valid ISO-8601 timestamp.");
            }
        }
    }

    private static String sanitizeSearch(String raw) {
        if (raw == null || raw.isBlank()) {
            return null;
        }
        String trimmed = raw.trim();
        return trimmed.length() > 120 ? trimmed.substring(0, 120) : trimmed;
    }
}
