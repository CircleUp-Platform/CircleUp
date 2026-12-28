package com.circleup.auth.service;

import com.circleup.auth.dto.AdminAuditLogPageResponse;
import com.circleup.auth.dto.AdminAuditLogResponse;
import com.circleup.auth.exception.InvalidAdminRequestException;
import com.circleup.auth.model.AuthAuditEventType;
import com.circleup.auth.model.AuthAuditLog;
import com.circleup.auth.model.AuthAuditOutcome;
import com.circleup.auth.repository.AuthAuditLogRepository;
import jakarta.persistence.criteria.Predicate;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Sort;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.UUID;

/**
 * Read-only query service for immutable security audit logs.
 */
@Service
public class AdminAuditLogService {

	public static final int DEFAULT_PAGE = 0;
	public static final int DEFAULT_PAGE_SIZE = 20;
	public static final int MAX_PAGE_SIZE = 100;

	private final AuthAuditLogRepository auditLogRepository;

	public AdminAuditLogService(AuthAuditLogRepository auditLogRepository) {
		this.auditLogRepository = auditLogRepository;
	}

	@Transactional(readOnly = true)
	public AdminAuditLogPageResponse listAuditLogs(
			String eventTypeFilter,
			String actorIdFilter,
			String outcomeFilter,
			String fromFilter,
			String toFilter,
			int page,
			int size,
			String sortDirection
	) {
		validatePagination(page, size);
		Sort.Direction direction = parseSortDirection(sortDirection);
		AuthAuditEventType eventType = parseOptionalEventType(eventTypeFilter);
		UUID actorId = parseOptionalUuid(actorIdFilter, "actorId");
		AuthAuditOutcome outcome = parseOptionalOutcome(outcomeFilter);
		Instant from = parseOptionalInstant(fromFilter, "from");
		Instant to = parseOptionalInstant(toFilter, "to");

		if (from != null && to != null && from.isAfter(to)) {
			throw new InvalidAdminRequestException("'from' timestamp must not be after 'to' timestamp.");
		}

		Pageable pageable = PageRequest.of(page, size, Sort.by(direction, "eventTimestamp"));
		Specification<AuthAuditLog> spec = buildSpecification(eventType, actorId, outcome, from, to);
		Page<AdminAuditLogResponse> results = auditLogRepository.findAll(spec, pageable)
				.map(AdminAuditLogResponse::from);
		return AdminAuditLogPageResponse.from(results);
	}

	private static Specification<AuthAuditLog> buildSpecification(
			AuthAuditEventType eventType,
			UUID actorId,
			AuthAuditOutcome outcome,
			Instant from,
			Instant to
	) {
		return (root, query, cb) -> {
			List<Predicate> predicates = new ArrayList<>();
			if (eventType != null) {
				predicates.add(cb.equal(root.get("eventType"), eventType));
			}
			if (actorId != null) {
				predicates.add(cb.equal(root.get("userId"), actorId));
			}
			if (outcome != null) {
				predicates.add(cb.equal(root.get("outcome"), outcome));
			}
			if (from != null) {
				predicates.add(cb.greaterThanOrEqualTo(root.get("eventTimestamp"), from));
			}
			if (to != null) {
				predicates.add(cb.lessThanOrEqualTo(root.get("eventTimestamp"), to));
			}
			return cb.and(predicates.toArray(new Predicate[0]));
		};
	}

	private static void validatePagination(int page, int size) {
		if (page < 0) {
			throw new InvalidAdminRequestException("page must be zero or greater.");
		}
		if (size < 1 || size > MAX_PAGE_SIZE) {
			throw new InvalidAdminRequestException("size must be between 1 and " + MAX_PAGE_SIZE + ".");
		}
	}

	private static Sort.Direction parseSortDirection(String sortDirection) {
		if (sortDirection == null || sortDirection.isBlank()) {
			return Sort.Direction.DESC;
		}
		String normalized = sortDirection.trim().toLowerCase(Locale.ROOT);
		return switch (normalized) {
			case "asc" -> Sort.Direction.ASC;
			case "desc" -> Sort.Direction.DESC;
			default -> throw new InvalidAdminRequestException("sort must be 'asc' or 'desc'.");
		};
	}

	private static AuthAuditEventType parseOptionalEventType(String raw) {
		if (raw == null || raw.isBlank()) {
			return null;
		}
		try {
			return AuthAuditEventType.valueOf(raw.trim().toUpperCase(Locale.ROOT));
		} catch (IllegalArgumentException ex) {
			throw new InvalidAdminRequestException("Invalid eventType filter.");
		}
	}

	private static AuthAuditOutcome parseOptionalOutcome(String raw) {
		if (raw == null || raw.isBlank()) {
			return null;
		}
		try {
			return AuthAuditOutcome.valueOf(raw.trim().toUpperCase(Locale.ROOT));
		} catch (IllegalArgumentException ex) {
			throw new InvalidAdminRequestException("Invalid outcome filter. Use SUCCESS or FAILURE.");
		}
	}

	private static UUID parseOptionalUuid(String raw, String fieldName) {
		if (raw == null || raw.isBlank()) {
			return null;
		}
		try {
			return UUID.fromString(raw.trim());
		} catch (IllegalArgumentException ex) {
			throw new InvalidAdminRequestException(fieldName + " must be a valid UUID.");
		}
	}

	private static Instant parseOptionalInstant(String raw, String fieldName) {
		if (raw == null || raw.isBlank()) {
			return null;
		}
		try {
			return Instant.parse(raw.trim());
		} catch (DateTimeParseException ex) {
			throw new InvalidAdminRequestException(fieldName + " must be a valid ISO-8601 timestamp.");
		}
	}
}
