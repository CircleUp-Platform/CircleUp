package com.circleup.call.service;

import com.circleup.call.dto.AdminCallDetailResponse;
import com.circleup.call.dto.AdminCallItemResponse;
import com.circleup.call.dto.AdminCallPageResponse;
import com.circleup.call.dto.AdminCallSummaryResponse;
import com.circleup.call.entity.CallSession;
import com.circleup.call.entity.CallStatus;
import com.circleup.call.entity.CallType;
import com.circleup.call.entity.ParticipantStatus;
import com.circleup.call.repository.CallParticipantRepository;
import com.circleup.call.repository.CallSessionRepository;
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
 * Read-only platform-wide call oversight service for ROLE_ADMIN callers.
 * Never accesses LiveKit, never exposes roomName or participant PII, and never invokes GroupMembershipClient.
 */
@Service
public class AdminCallService {

	public static final int MAX_PAGE_SIZE = 100;

	private final CallSessionRepository callSessionRepository;
	private final CallParticipantRepository callParticipantRepository;

	public AdminCallService(
			CallSessionRepository callSessionRepository,
			CallParticipantRepository callParticipantRepository
	) {
		this.callSessionRepository = callSessionRepository;
		this.callParticipantRepository = callParticipantRepository;
	}

	@Transactional(readOnly = true)
	public AdminCallPageResponse listCalls(
			boolean isAdmin,
			String groupIdRaw,
			String callTypeRaw,
			String statusRaw,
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
		CallType callType = parseOptionalCallType(callTypeRaw);
		CallStatus status = parseOptionalStatus(statusRaw);
		Instant from = parseOptionalInstant(fromRaw, "from");
		Instant to = parseOptionalInstant(toRaw, "to");

		if (from != null && to != null && from.isAfter(to)) {
			throw new IllegalArgumentException("'from' timestamp must not be after 'to' timestamp.");
		}

		Pageable pageable = PageRequest.of(page, size, Sort.by(direction, "startedAt"));
		Specification<CallSession> spec = buildSpecification(groupId, callType, status, from, to);
		Page<AdminCallItemResponse> result = callSessionRepository.findAll(spec, pageable)
				.map(AdminCallItemResponse::from);
		return AdminCallPageResponse.from(result);
	}

	@Transactional(readOnly = true)
	public AdminCallDetailResponse getCallById(boolean isAdmin, UUID callId) {
		requireAdmin(isAdmin);
		CallSession session = callSessionRepository.findById(callId)
				.orElseThrow(() -> new ResourceNotFoundException("Call session not found."));

		long joinedCount = callParticipantRepository.countByCallIdAndStatus(callId, ParticipantStatus.JOINED);
		long leftCount = callParticipantRepository.countByCallIdAndStatus(callId, ParticipantStatus.LEFT);
		AdminCallDetailResponse.ParticipantSummary summary = new AdminCallDetailResponse.ParticipantSummary(
				joinedCount,
				leftCount,
				joinedCount + leftCount
		);
		return AdminCallDetailResponse.from(session, summary);
	}

	@Transactional(readOnly = true)
	public AdminCallSummaryResponse getCallSummary(boolean isAdmin) {
		requireAdmin(isAdmin);
		long totalCalls = callSessionRepository.count();
		long activeCalls = callSessionRepository.countByStatus(CallStatus.ACTIVE);
		long endedCalls = callSessionRepository.countByStatus(CallStatus.ENDED);
		long audioCalls = callSessionRepository.countByCallType(CallType.AUDIO);
		long videoCalls = callSessionRepository.countByCallType(CallType.VIDEO);
		return new AdminCallSummaryResponse(totalCalls, activeCalls, endedCalls, audioCalls, videoCalls);
	}

	private static Specification<CallSession> buildSpecification(
			UUID groupId,
			CallType callType,
			CallStatus status,
			Instant from,
			Instant to
	) {
		return (root, query, cb) -> {
			List<Predicate> predicates = new ArrayList<>();
			if (groupId != null) {
				predicates.add(cb.equal(root.get("groupId"), groupId));
			}
			if (callType != null) {
				predicates.add(cb.equal(root.get("callType"), callType));
			}
			if (status != null) {
				predicates.add(cb.equal(root.get("status"), status));
			}
			if (from != null) {
				predicates.add(cb.greaterThanOrEqualTo(root.get("startedAt"), from));
			}
			if (to != null) {
				predicates.add(cb.lessThanOrEqualTo(root.get("startedAt"), to));
			}
			return cb.and(predicates.toArray(new Predicate[0]));
		};
	}

	private static void requireAdmin(boolean isAdmin) {
		if (!isAdmin) {
			throw new GroupAccessDeniedException("Administrator privileges are required.");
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

	private static CallType parseOptionalCallType(String raw) {
		if (raw == null || raw.isBlank()) {
			return null;
		}
		try {
			return CallType.valueOf(raw.trim().toUpperCase(Locale.ROOT));
		} catch (IllegalArgumentException ex) {
			throw new IllegalArgumentException("callType must be 'AUDIO' or 'VIDEO'.");
		}
	}

	private static CallStatus parseOptionalStatus(String raw) {
		if (raw == null || raw.isBlank()) {
			return null;
		}
		try {
			return CallStatus.valueOf(raw.trim().toUpperCase(Locale.ROOT));
		} catch (IllegalArgumentException ex) {
			throw new IllegalArgumentException("status must be 'ACTIVE' or 'ENDED'.");
		}
	}

	private static UUID parseOptionalUuid(String raw, String fieldName) {
		if (raw == null || raw.isBlank()) {
			return null;
		}
		try {
			return UUID.fromString(raw.trim());
		} catch (IllegalArgumentException ex) {
			throw new IllegalArgumentException(fieldName + " must be a valid UUID.");
		}
	}

	private static Instant parseOptionalInstant(String raw, String fieldName) {
		if (raw == null || raw.isBlank()) {
			return null;
		}
		try {
			return Instant.parse(raw.trim());
		} catch (DateTimeParseException ex) {
			throw new IllegalArgumentException(fieldName + " must be a valid ISO-8601 timestamp.");
		}
	}
}
