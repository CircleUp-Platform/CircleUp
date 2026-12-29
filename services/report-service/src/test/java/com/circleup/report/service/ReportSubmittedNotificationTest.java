package com.circleup.report.service;

import com.circleup.grpc.notification.v1.NotificationReferenceType;
import com.circleup.grpc.notification.v1.NotificationType;
import com.circleup.report.client.NotificationEventPublisher;
import com.circleup.report.client.NotificationEventPublisher.NotificationPayload;
import com.circleup.report.dto.CreateReportRequest;
import com.circleup.report.entity.Report;
import com.circleup.report.entity.ReportReason;
import com.circleup.report.entity.ReportTargetType;
import com.circleup.report.repository.ModerationActionRepository;
import com.circleup.report.repository.ReportRepository;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class ReportSubmittedNotificationTest {

	@Mock private ReportRepository reportRepository;
	@Mock private ModerationActionRepository moderationActionRepository;
	@Mock private NotificationEventPublisher notificationPublisher;

	@Test
	void createReportNotifiesConfiguredModeratorsWithoutLeakingSensitiveDetails() {
		UUID reporter = UUID.randomUUID();
		UUID targetUser = UUID.randomUUID();
		UUID moderator = UUID.randomUUID();

		when(reportRepository.existsByActiveDedupKey(any())).thenReturn(false);
		when(reportRepository.saveAndFlush(any(Report.class))).thenAnswer(inv -> inv.getArgument(0));

		ReportService service = new ReportService(
				reportRepository, moderationActionRepository, null, notificationPublisher, List.of(reporter, moderator)
		);

		var created = service.createReport(reporter, new CreateReportRequest(
				ReportTargetType.USER, targetUser, ReportReason.HARASSMENT, "SECRET DESCRIPTION TEXT"
		));

		ArgumentCaptor<NotificationPayload> captor = ArgumentCaptor.forClass(NotificationPayload.class);
		verify(notificationPublisher).publishAfterCommit(captor.capture());
		NotificationPayload p = captor.getValue();
		assertThat(p.type()).isEqualTo(NotificationType.REPORT_SUBMITTED);
		assertThat(p.recipientUserId()).isEqualTo(moderator.toString());
		assertThat(p.referenceType()).isEqualTo(NotificationReferenceType.REPORT);
		assertThat(p.referenceId()).isEqualTo(created.id().toString());
		assertThat(p.dedupKey()).isEqualTo("REPORT_SUBMITTED:" + created.id() + ":" + moderator);
		assertThat(p.body()).doesNotContain("SECRET DESCRIPTION TEXT");
		assertThat(p.body()).doesNotContain(reporter.toString());
		assertThat(p.body()).doesNotContain(targetUser.toString());
	}

	@Test
	void rejectedSelfReportDoesNotPublishNotification() {
		UUID reporter = UUID.randomUUID();
		UUID moderator = UUID.randomUUID();
		ReportService service = new ReportService(
				reportRepository, moderationActionRepository, null, notificationPublisher, List.of(moderator)
		);

		assertThatThrownBy(() -> service.createReport(reporter, new CreateReportRequest(
				ReportTargetType.USER, reporter, ReportReason.SPAM, "self"
		))).isInstanceOf(BadRequestException.class);

		verify(notificationPublisher, never()).publishAfterCommit(any());
	}
}
