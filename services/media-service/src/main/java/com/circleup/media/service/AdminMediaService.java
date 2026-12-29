package com.circleup.media.service;

import com.circleup.media.dto.AdminMediaItemResponse;
import com.circleup.media.dto.AdminMediaPageResponse;
import com.circleup.media.dto.AdminMediaSummaryResponse;
import com.circleup.media.entity.Media;
import com.circleup.media.entity.MediaType;
import com.circleup.media.entity.UploadStatus;
import com.circleup.media.repository.MediaRepository;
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
 * Read-only platform-wide media metadata oversight service for ROLE_ADMIN callers.
 * Never accesses MinIO storage, never issues download URLs, and never calls GroupMembershipClient.
 */
@Service
public class AdminMediaService {

	public static final int MAX_PAGE_SIZE = 100;

	private final MediaRepository mediaRepository;

	public AdminMediaService(MediaRepository mediaRepository) {
		this.mediaRepository = mediaRepository;
	}

	@Transactional(readOnly = true)
	public AdminMediaPageResponse listMedia(
			boolean isAdmin,
			String groupIdRaw,
			String uploadedByRaw,
			String mediaTypeRaw,
			String uploadStatusRaw,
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
		UUID uploadedBy = parseOptionalUuid(uploadedByRaw, "uploadedBy");
		MediaType mediaType = parseOptionalMediaType(mediaTypeRaw);
		UploadStatus uploadStatus = parseOptionalUploadStatus(uploadStatusRaw);
		String sanitizedSearch = sanitizeSearch(search);
		Instant from = parseOptionalInstant(fromRaw, "from");
		Instant to = parseOptionalInstant(toRaw, "to");

		if (from != null && to != null && from.isAfter(to)) {
			throw new InvalidRequestException("'from' timestamp must not be after 'to' timestamp.", List.of());
		}

		Pageable pageable = PageRequest.of(page, size, Sort.by(direction, "createdAt"));
		Specification<Media> spec = buildSpecification(groupId, uploadedBy, mediaType, uploadStatus, sanitizedSearch, from, to);
		Page<AdminMediaItemResponse> result = mediaRepository.findAll(spec, pageable)
				.map(AdminMediaItemResponse::from);
		return AdminMediaPageResponse.from(result);
	}

	@Transactional(readOnly = true)
	public AdminMediaItemResponse getMediaById(boolean isAdmin, UUID mediaId) {
		requireAdmin(isAdmin);
		Media media = mediaRepository.findById(mediaId)
				.orElseThrow(() -> new ResourceNotFoundException("Media item not found."));
		return AdminMediaItemResponse.from(media);
	}

	@Transactional(readOnly = true)
	public AdminMediaSummaryResponse getMediaSummary(boolean isAdmin) {
		requireAdmin(isAdmin);
		long totalItems = mediaRepository.count();
		long readyItems = mediaRepository.countByUploadStatus(UploadStatus.READY);
		long pendingItems = mediaRepository.countByUploadStatus(UploadStatus.PENDING);
		long failedItems = mediaRepository.countByUploadStatus(UploadStatus.FAILED);
		long imageCount = mediaRepository.countByMediaType(MediaType.IMAGE);
		long videoCount = mediaRepository.countByMediaType(MediaType.VIDEO);
		long totalStorageBytes = mediaRepository.sumFileSizeBytes();
		return new AdminMediaSummaryResponse(
				totalItems,
				readyItems,
				pendingItems,
				failedItems,
				imageCount,
				videoCount,
				totalStorageBytes
		);
	}

	private static Specification<Media> buildSpecification(
			UUID groupId,
			UUID uploadedBy,
			MediaType mediaType,
			UploadStatus uploadStatus,
			String search,
			Instant from,
			Instant to
	) {
		return (root, query, cb) -> {
			List<Predicate> predicates = new ArrayList<>();
			if (groupId != null) {
				predicates.add(cb.equal(root.get("groupId"), groupId));
			}
			if (uploadedBy != null) {
				predicates.add(cb.equal(root.get("uploadedBy"), uploadedBy));
			}
			if (mediaType != null) {
				predicates.add(cb.equal(root.get("mediaType"), mediaType));
			}
			if (uploadStatus != null) {
				predicates.add(cb.equal(root.get("uploadStatus"), uploadStatus));
			}
			if (search != null) {
				String pattern = "%" + search.toLowerCase(Locale.ROOT) + "%";
				predicates.add(cb.or(
						cb.like(cb.lower(root.get("originalFilename")), pattern),
						cb.like(cb.lower(cb.coalesce(root.get("caption"), "")), pattern)
				));
			}
			if (from != null) {
				predicates.add(cb.greaterThanOrEqualTo(root.get("createdAt"), from));
			}
			if (to != null) {
				predicates.add(cb.lessThanOrEqualTo(root.get("createdAt"), to));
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
			throw new InvalidRequestException("page must be zero or greater.", List.of());
		}
		if (size < 1 || size > MAX_PAGE_SIZE) {
			throw new InvalidRequestException("size must be between 1 and " + MAX_PAGE_SIZE + ".", List.of());
		}
	}

	private static Sort.Direction parseSortDirection(String sortDirection) {
		if (sortDirection == null || sortDirection.isBlank()) {
			return Sort.Direction.DESC;
		}
		return switch (sortDirection.trim().toLowerCase(Locale.ROOT)) {
			case "asc" -> Sort.Direction.ASC;
			case "desc" -> Sort.Direction.DESC;
			default -> throw new InvalidRequestException("sort must be 'asc' or 'desc'.", List.of());
		};
	}

	private static MediaType parseOptionalMediaType(String raw) {
		if (raw == null || raw.isBlank()) {
			return null;
		}
		try {
			return MediaType.valueOf(raw.trim().toUpperCase(Locale.ROOT));
		} catch (IllegalArgumentException ex) {
			throw new InvalidRequestException("mediaType must be 'IMAGE' or 'VIDEO'.", List.of());
		}
	}

	private static UploadStatus parseOptionalUploadStatus(String raw) {
		if (raw == null || raw.isBlank()) {
			return null;
		}
		try {
			return UploadStatus.valueOf(raw.trim().toUpperCase(Locale.ROOT));
		} catch (IllegalArgumentException ex) {
			throw new InvalidRequestException("uploadStatus must be 'PENDING', 'READY', or 'FAILED'.", List.of());
		}
	}

	private static UUID parseOptionalUuid(String raw, String fieldName) {
		if (raw == null || raw.isBlank()) {
			return null;
		}
		try {
			return UUID.fromString(raw.trim());
		} catch (IllegalArgumentException ex) {
			throw new InvalidRequestException(fieldName + " must be a valid UUID.", List.of());
		}
	}

	private static Instant parseOptionalInstant(String raw, String fieldName) {
		if (raw == null || raw.isBlank()) {
			return null;
		}
		try {
			return Instant.parse(raw.trim());
		} catch (DateTimeParseException ex) {
			throw new InvalidRequestException(fieldName + " must be a valid ISO-8601 timestamp.", List.of());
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
