package com.circleup.report.service;

import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import com.circleup.grpc.notification.v1.NotificationReferenceType;
import com.circleup.grpc.notification.v1.NotificationType;
import com.circleup.report.client.NotificationEventPublisher;
import com.circleup.report.client.NotificationEventPublisher.NotificationPayload;
import com.circleup.report.dto.CreateReportRequest;
import com.circleup.report.dto.ModerationDecisionRequest;
import com.circleup.report.entity.ModerationAction;
import com.circleup.report.entity.Report;
import com.circleup.report.entity.ReportReason;
import com.circleup.report.entity.ReportStatus;
import com.circleup.report.entity.ReportTargetType;
import com.circleup.report.repository.ModerationActionRepository;
import com.circleup.report.repository.ReportRepository;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

class ReportNotificationEventsTest {

	private ReportRepository reportRepository;
	private ModerationActionRepository moderationActionRepository;
	private NotificationEventPublisher notificationPublisher;
	private ReportService reportService;

	@BeforeEach
	void setUp() {
		reportRepository = mock(ReportRepository.class);
		moderationActionRepository = mock(ModerationActionRepository.class);
		notificationPublisher = mock(NotificationEventPublisher.class);
		reportService = new ReportService(reportRepository, moderationActionRepository, null, notificationPublisher);
	}

	@Test
	void decideReportPublishesNonSensitiveReportDecisionAfterCommit() {
		UUID reportId = UUID.randomUUID();
		UUID reporterId = UUID.randomUUID();
		UUID targetUserId = UUID.randomUUID();
		UUID adminId = UUID.randomUUID();
		Report report = new Report(
				reportId, reporterId, ReportTargetType.USER, targetUserId,
				ReportReason.SPAM, "Private user report description", Instant.now()
		);

		when(reportRepository.findByIdForUpdate(reportId)).thenReturn(Optional.of(report));
		when(reportRepository.save(any(Report.class))).thenAnswer(inv -> inv.getArgument(0));
		when(moderationActionRepository.save(any(ModerationAction.class))).thenAnswer(inv -> inv.getArgument(0));
		when(moderationActionRepository.findByReportIdOrderByCreatedAtAsc(reportId)).thenReturn(List.of());

		reportService.decideReport(adminId, true, reportId,
				new ModerationDecisionRequest(ReportStatus.RESOLVED, "Internal confidential moderation note"));

		ArgumentCaptor<NotificationPayload> captor = ArgumentCaptor.forClass(NotificationPayload.class);
		verify(notificationPublisher, times(1)).publishAfterCommit(captor.capture());
		NotificationPayload payload = captor.getValue();
		assertThat(payload.type()).isEqualTo(NotificationType.REPORT_DECISION);
		assertThat(payload.recipientUserId()).isEqualTo(reporterId.toString());
		assertThat(payload.actorUserId()).isEqualTo(adminId.toString());
		assertThat(payload.referenceType()).isEqualTo(NotificationReferenceType.REPORT);
		assertThat(payload.referenceId()).isEqualTo(reportId.toString());
		assertThat(payload.groupId()).isNull();
		assertThat(payload.dedupKey()).isEqualTo("REPORT_DECISION:" + reportId + ":RESOLVED:" + reporterId);
		assertThat(payload.body()).doesNotContain("confidential").doesNotContain("Private user report");
	}

	@Test
	void groupReportDecisionIncludesTargetGroupId() {
		UUID reportId = UUID.randomUUID();
		UUID reporterId = UUID.randomUUID();
		UUID groupId = UUID.randomUUID();
		UUID adminId = UUID.randomUUID();
		Report report = new Report(
				reportId, reporterId, ReportTargetType.GROUP, groupId,
				ReportReason.HARASSMENT, "Group report", Instant.now()
		);

		when(reportRepository.findByIdForUpdate(reportId)).thenReturn(Optional.of(report));
		when(reportRepository.save(any(Report.class))).thenAnswer(inv -> inv.getArgument(0));
		when(moderationActionRepository.save(any(ModerationAction.class))).thenAnswer(inv -> inv.getArgument(0));
		when(moderationActionRepository.findByReportIdOrderByCreatedAtAsc(reportId)).thenReturn(List.of());

		reportService.decideReport(adminId, true, reportId,
				new ModerationDecisionRequest(ReportStatus.REJECTED, "No violation found"));

		ArgumentCaptor<NotificationPayload> captor = ArgumentCaptor.forClass(NotificationPayload.class);
		verify(notificationPublisher, times(1)).publishAfterCommit(captor.capture());
		assertThat(captor.getValue().groupId()).isEqualTo(groupId.toString());
		assertThat(captor.getValue().dedupKey()).isEqualTo("REPORT_DECISION:" + reportId + ":REJECTED:" + reporterId);
	}

	@Test
	void repeatedDecisionOnTerminalReportPublishesNoNotification() {
		UUID reportId = UUID.randomUUID();
		UUID reporterId = UUID.randomUUID();
		UUID adminId = UUID.randomUUID();
		Report report = new Report(
				reportId, reporterId, ReportTargetType.USER, UUID.randomUUID(),
				ReportReason.SPAM, "Already resolved", Instant.now()
		);
		report.decide(adminId, ReportStatus.RESOLVED, "Done", Instant.now());

		when(reportRepository.findByIdForUpdate(reportId)).thenReturn(Optional.of(report));

		assertThatThrownBy(() -> reportService.decideReport(adminId, true, reportId,
				new ModerationDecisionRequest(ReportStatus.REJECTED, "Retry")))
				.isInstanceOf(ResourceConflictException.class);
		verifyNoInteractions(notificationPublisher);
	}

	@Test
	void nonAdminDecisionIsRejectedWithoutNotification() {
		assertThatThrownBy(() -> reportService.decideReport(
				UUID.randomUUID(), false, UUID.randomUUID(),
				new ModerationDecisionRequest(ReportStatus.RESOLVED, "Nope")))
				.isInstanceOf(ReportAccessDeniedException.class);
		verifyNoInteractions(notificationPublisher);
	}

	@Test
	void createReportDoesNotEmitReportSubmittedNotification() {
		UUID reporterId = UUID.randomUUID();
		UUID targetId = UUID.randomUUID();
		when(reportRepository.existsByActiveDedupKey(any())).thenReturn(false);
		when(reportRepository.saveAndFlush(any(Report.class))).thenAnswer(inv -> inv.getArgument(0));

		reportService.createReport(reporterId,
				new CreateReportRequest(ReportTargetType.USER, targetId, ReportReason.SPAM, "Spam"));

		verifyNoInteractions(notificationPublisher);
	}
}
