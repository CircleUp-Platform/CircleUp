package com.circleup.report.service;

import com.circleup.grpc.notification.v1.NotificationReferenceType;
import com.circleup.grpc.notification.v1.NotificationType;
import com.circleup.report.client.NotificationEventPublisher;
import com.circleup.report.client.NotificationEventPublisher.NotificationPayload;
import com.circleup.report.dto.CreateReportRequest;
import com.circleup.report.dto.ModerationActionResponse;
import com.circleup.report.dto.ModerationDecisionRequest;
import com.circleup.report.dto.ReportResponse;
import com.circleup.report.entity.ModerationAction;
import com.circleup.report.entity.ModerationActionType;
import com.circleup.report.entity.Report;
import com.circleup.report.entity.ReportStatus;
import com.circleup.report.entity.ReportTargetType;
import com.circleup.report.repository.ModerationActionRepository;
import com.circleup.report.repository.ReportRepository;
import io.micrometer.core.instrument.MeterRegistry;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.Collections;
import java.util.List;
import java.util.UUID;

/**
 * Core domain service for user/group reporting and audit-only admin moderation.
 * Decisions never automatically modify users or groups in other services.
 */
@Service
public class ReportService {

	private static final String METRIC_REPORTS_CREATED = "circleup.report.created";
	private static final String METRIC_MODERATION_DECISIONS = "circleup.report.moderation.decisions";

	private final ReportRepository reportRepository;
	private final ModerationActionRepository moderationActionRepository;
	private final MeterRegistry meterRegistry;
	private final NotificationEventPublisher notificationPublisher;
	private final List<UUID> moderationRecipientIds;

	public ReportService(
			ReportRepository reportRepository,
			ModerationActionRepository moderationActionRepository
	) {
		this(reportRepository, moderationActionRepository, (MeterRegistry) null, null, List.of());
	}

	@Autowired
	public ReportService(
			ReportRepository reportRepository,
			ModerationActionRepository moderationActionRepository,
			ObjectProvider<MeterRegistry> meterRegistryProvider,
			ObjectProvider<NotificationEventPublisher> notificationPublisherProvider,
			@org.springframework.beans.factory.annotation.Value("${circleup.report.moderation-recipient-ids:}") String recipientIdsConfig
	) {
		this(reportRepository, moderationActionRepository,
				meterRegistryProvider != null ? meterRegistryProvider.getIfAvailable() : null,
				notificationPublisherProvider != null ? notificationPublisherProvider.getIfAvailable() : null,
				parseUuidList(recipientIdsConfig));
	}

	ReportService(
			ReportRepository reportRepository,
			ModerationActionRepository moderationActionRepository,
			MeterRegistry meterRegistry
	) {
		this(reportRepository, moderationActionRepository, meterRegistry, null, List.of());
	}

	ReportService(
			ReportRepository reportRepository,
			ModerationActionRepository moderationActionRepository,
			MeterRegistry meterRegistry,
			NotificationEventPublisher notificationPublisher
	) {
		this(reportRepository, moderationActionRepository, meterRegistry, notificationPublisher, List.of());
	}

	ReportService(
			ReportRepository reportRepository,
			ModerationActionRepository moderationActionRepository,
			MeterRegistry meterRegistry,
			NotificationEventPublisher notificationPublisher,
			List<UUID> moderationRecipientIds
	) {
		this.reportRepository = reportRepository;
		this.moderationActionRepository = moderationActionRepository;
		this.meterRegistry = meterRegistry;
		this.notificationPublisher = notificationPublisher;
		this.moderationRecipientIds = moderationRecipientIds != null ? List.copyOf(moderationRecipientIds) : List.of();
	}

	@Transactional
	public ReportResponse createReport(UUID reporterUserId, CreateReportRequest request) {
		if (request.targetType() == ReportTargetType.USER && reporterUserId.equals(request.targetId())) {
			throw new BadRequestException("You cannot submit a report against yourself.");
		}

		String dedupKey = Report.buildDedupKey(reporterUserId, request.targetType(), request.targetId());
		if (reportRepository.existsByActiveDedupKey(dedupKey)) {
			throw new ResourceConflictException("An open report for this target already exists.");
		}

		String normalizedDescription = trimToNull(request.description());
		Instant now = Instant.now();
		Report report = new Report(
				UUID.randomUUID(),
				reporterUserId,
				request.targetType(),
				request.targetId(),
				request.reason(),
				normalizedDescription,
				now
		);

		try {
			Report saved = reportRepository.saveAndFlush(report);
			if (meterRegistry != null) {
				meterRegistry.counter(METRIC_REPORTS_CREATED, "target_type", saved.getTargetType().name()).increment();
			}
			// Notify configured authorized moderation recipients post-commit with minimal PII-free payload
			if (notificationPublisher != null && !moderationRecipientIds.isEmpty()) {
				String targetLabel = saved.getTargetType().name().toLowerCase();
				for (UUID recipientId : moderationRecipientIds) {
					if (recipientId == null || recipientId.equals(reporterUserId)) {
						continue;
					}
					notificationPublisher.publishAfterCommit(new NotificationPayload(
							recipientId.toString(),
							reporterUserId.toString(),
							NotificationType.REPORT_SUBMITTED,
							"New report submitted",
							"A new " + targetLabel + " report is awaiting moderation review.",
							NotificationReferenceType.REPORT,
							saved.getId().toString(),
							null,
							"REPORT_SUBMITTED:" + saved.getId() + ":" + recipientId
					));
				}
			}
			return ReportResponse.from(saved, Collections.emptyList());
		} catch (DataIntegrityViolationException ex) {
			throw new ResourceConflictException("An open report for this target already exists.");
		}
	}

	@Transactional(readOnly = true)
	public Page<ReportResponse> listMyReports(UUID reporterUserId, Pageable pageable) {
		return reportRepository.findByReporterUserIdOrderByCreatedAtDesc(reporterUserId, pageable)
				.map(report -> ReportResponse.from(report, Collections.emptyList()));
	}

	@Transactional(readOnly = true)
	public ReportResponse getReport(UUID actorUserId, boolean isAdmin, UUID reportId) {
		Report report = reportRepository.findById(reportId)
				.orElseThrow(() -> new ResourceNotFoundException("Report not found."));
		boolean isOwner = report.getReporterUserId().equals(actorUserId);
		if (!isOwner && !isAdmin) {
			throw new ReportAccessDeniedException("You do not have permission to view this report.");
		}
		List<ModerationActionResponse> actions = isAdmin
				? moderationActionRepository.findByReportIdOrderByCreatedAtAsc(reportId).stream()
						.map(ModerationActionResponse::from)
						.toList()
				: Collections.emptyList();
		return ReportResponse.from(report, actions);
	}

	@Transactional(readOnly = true)
	public Page<ReportResponse> listModerationQueue(
			boolean isAdmin,
			ReportStatus status,
			ReportTargetType targetType,
			Pageable pageable
	) {
		requireAdmin(isAdmin);
		return reportRepository.findModerationQueue(status, targetType, pageable)
				.map(report -> ReportResponse.from(report, Collections.emptyList()));
	}

	@Transactional
	public ReportResponse startReview(UUID adminUserId, boolean isAdmin, UUID reportId) {
		requireAdmin(isAdmin);
		Report report = reportRepository.findByIdForUpdate(reportId)
				.orElseThrow(() -> new ResourceNotFoundException("Report not found."));

		if (report.getStatus() != ReportStatus.PENDING) {
			throw new ResourceConflictException("Only PENDING reports can move to UNDER_REVIEW.");
		}

		Instant now = Instant.now();
		ReportStatus previous = report.getStatus();
		report.startReview(adminUserId, now);
		Report saved = reportRepository.save(report);

		moderationActionRepository.save(new ModerationAction(
				UUID.randomUUID(),
				saved.getId(),
				adminUserId,
				ModerationActionType.START_REVIEW,
				previous,
				ReportStatus.UNDER_REVIEW,
				null,
				now
		));
		recordModerationAction(ModerationActionType.START_REVIEW);

		return toAdminResponse(saved);
	}

	@Transactional
	public ReportResponse decideReport(
			UUID adminUserId,
			boolean isAdmin,
			UUID reportId,
			ModerationDecisionRequest request
	) {
		requireAdmin(isAdmin);
		ReportStatus decision = request.decision();
		if (decision != ReportStatus.RESOLVED && decision != ReportStatus.REJECTED) {
			throw new BadRequestException("Decision must be RESOLVED or REJECTED.");
		}
		String note = request.resolutionNote() != null ? request.resolutionNote().trim() : "";
		if (note.isEmpty()) {
			throw new BadRequestException("resolutionNote is required.");
		}

		Report report = reportRepository.findByIdForUpdate(reportId)
				.orElseThrow(() -> new ResourceNotFoundException("Report not found."));

		if (report.getStatus().isTerminal()) {
			throw new ResourceConflictException("This report has already been finalized.");
		}

		Instant now = Instant.now();
		ReportStatus previous = report.getStatus();
		report.decide(adminUserId, decision, note, now);
		Report saved = reportRepository.save(report);

		ModerationActionType actionType = decision == ReportStatus.RESOLVED
				? ModerationActionType.RESOLVE
				: ModerationActionType.REJECT;
		moderationActionRepository.save(new ModerationAction(
				UUID.randomUUID(),
				saved.getId(),
				adminUserId,
				actionType,
				previous,
				decision,
				note,
				now
		));
		recordModerationAction(actionType);

		if (notificationPublisher != null) {
			String reportIdStr = saved.getId().toString();
			String recipientIdStr = saved.getReporterUserId().toString();
			String groupIdStr = saved.getTargetType() == ReportTargetType.GROUP
					? saved.getTargetId().toString()
					: null;
			String dedupKey = "REPORT_DECISION:" + reportIdStr + ":" + decision.name() + ":" + recipientIdStr;
			notificationPublisher.publishAfterCommit(new NotificationPayload(
					recipientIdStr,
					adminUserId.toString(),
					NotificationType.REPORT_DECISION,
					"Report decision",
					"Your report has been marked as " + decision.name() + ".",
					NotificationReferenceType.REPORT,
					reportIdStr,
					groupIdStr,
					dedupKey
			));
		}

		return toAdminResponse(saved);
	}

	private void recordModerationAction(ModerationActionType actionType) {
		if (meterRegistry != null) {
			meterRegistry.counter(METRIC_MODERATION_DECISIONS, "action", actionType.name()).increment();
		}
	}

	private ReportResponse toAdminResponse(Report report) {
		List<ModerationActionResponse> actions = moderationActionRepository
				.findByReportIdOrderByCreatedAtAsc(report.getId()).stream()
				.map(ModerationActionResponse::from)
				.toList();
		return ReportResponse.from(report, actions);
	}

	private static void requireAdmin(boolean isAdmin) {
		if (!isAdmin) {
			throw new ReportAccessDeniedException("Administrator privileges are required.");
		}
	}

	private static List<UUID> parseUuidList(String raw) {
		if (raw == null || raw.isBlank()) {
			return List.of();
		}
		return java.util.Arrays.stream(raw.split(","))
				.map(String::trim)
				.filter(s -> !s.isEmpty())
				.map(s -> {
					try {
						return UUID.fromString(s);
					} catch (IllegalArgumentException ex) {
						return null;
					}
				})
				.filter(java.util.Objects::nonNull)
				.distinct()
				.toList();
	}

	private static String trimToNull(String value) {
		if (value == null) {
			return null;
		}
		String trimmed = value.trim();
		return trimmed.isEmpty() ? null : trimmed;
	}
}
