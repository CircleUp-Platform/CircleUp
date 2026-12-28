package com.circleup.notification.grpc;

import java.time.Instant;
import java.util.UUID;

import com.circleup.grpc.notification.v1.CreateNotificationOutcome;
import com.circleup.grpc.notification.v1.CreateNotificationRequest;
import com.circleup.grpc.notification.v1.CreateNotificationResponse;
import com.circleup.grpc.notification.v1.NotificationReferenceType;
import com.circleup.grpc.notification.v1.NotificationServiceGrpc;
import com.circleup.grpc.notification.v1.NotificationType;
import com.circleup.notification.dto.CreateNotificationCommand;
import com.circleup.notification.dto.NotificationCreationResult;
import com.circleup.notification.dto.NotificationResponse;
import com.circleup.notification.service.NotificationService;

import io.grpc.ManagedChannel;
import io.grpc.Server;
import io.grpc.Status;
import io.grpc.StatusRuntimeException;
import io.grpc.inprocess.InProcessChannelBuilder;
import io.grpc.inprocess.InProcessServerBuilder;
import jakarta.validation.ConstraintViolationException;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.dao.DataRetrievalFailureException;

import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

class NotificationGrpcServiceTest {

	private NotificationService notificationService;
	private Server server;
	private ManagedChannel channel;
	private NotificationServiceGrpc.NotificationServiceBlockingStub stub;

	@BeforeEach
	void setUp() throws Exception {
		notificationService = mock(NotificationService.class);
		String serverName = InProcessServerBuilder.generateName();
		server = InProcessServerBuilder.forName(serverName)
				.directExecutor()
				.addService(new NotificationGrpcService(notificationService))
				.build()
				.start();
		channel = InProcessChannelBuilder.forName(serverName)
				.directExecutor()
				.build();
		stub = NotificationServiceGrpc.newBlockingStub(channel);
	}

	@AfterEach
	void tearDown() {
		if (channel != null) {
			channel.shutdownNow();
		}
		if (server != null) {
			server.shutdownNow();
		}
	}

	@Test
	void createsNotificationSuccessfully() {
		UUID recipientId = UUID.randomUUID();
		UUID actorId = UUID.randomUUID();
		UUID groupId = UUID.randomUUID();
		UUID referenceId = UUID.randomUUID();
		UUID notificationId = UUID.randomUUID();
		Instant createdAt = Instant.parse("2026-12-26T16:00:00Z");

		when(notificationService.createNotificationWithOutcome(any(CreateNotificationCommand.class)))
				.thenReturn(NotificationCreationResult.created(sampleResponse(
						notificationId,
						recipientId,
						actorId,
						com.circleup.notification.entity.NotificationType.GROUP_INVITATION,
						createdAt
				)));

		CreateNotificationResponse response = stub.createNotification(CreateNotificationRequest.newBuilder()
				.setRecipientUserId(recipientId.toString())
				.setActorUserId(actorId.toString())
				.setType(NotificationType.GROUP_INVITATION)
				.setTitle("Group invitation")
				.setBody("You were invited to Weekend Trip.")
				.setReferenceType(NotificationReferenceType.INVITATION)
				.setReferenceId(referenceId.toString())
				.setGroupId(groupId.toString())
				.setDedupKey("group-invite:" + referenceId)
				.build());

		assertThat(response.getOutcome()).isEqualTo(CreateNotificationOutcome.CREATED);
		assertThat(response.getNotificationId()).isEqualTo(notificationId.toString());
		assertThat(response.getCreatedAt()).isEqualTo(createdAt.toString());
		verify(notificationService).createNotificationWithOutcome(any(CreateNotificationCommand.class));
	}

	@Test
	void returnsDeduplicatedOutcomeForDuplicateKey() {
		UUID recipientId = UUID.randomUUID();
		UUID existingId = UUID.randomUUID();
		Instant createdAt = Instant.parse("2026-12-26T16:01:00Z");

		when(notificationService.createNotificationWithOutcome(any(CreateNotificationCommand.class)))
				.thenReturn(NotificationCreationResult.deduplicated(sampleResponse(
						existingId,
						recipientId,
						null,
						com.circleup.notification.entity.NotificationType.EXPENSE_CREATED,
						createdAt
				)));

		CreateNotificationResponse response = stub.createNotification(CreateNotificationRequest.newBuilder()
				.setRecipientUserId(recipientId.toString())
				.setType(NotificationType.EXPENSE_CREATED)
				.setTitle("Expense added")
				.setBody("Dinner was added.")
				.setDedupKey("expense-created:123")
				.build());

		assertThat(response.getOutcome()).isEqualTo(CreateNotificationOutcome.DEDUPLICATED);
		assertThat(response.getNotificationId()).isEqualTo(existingId.toString());
	}

	@Test
	void returnsSuppressedOutcomeWhenPreferenceBlocksNotification() {
		UUID recipientId = UUID.randomUUID();
		when(notificationService.createNotificationWithOutcome(any(CreateNotificationCommand.class)))
				.thenReturn(NotificationCreationResult.suppressed());

		CreateNotificationResponse response = stub.createNotification(CreateNotificationRequest.newBuilder()
				.setRecipientUserId(recipientId.toString())
				.setType(NotificationType.CALL_STARTED)
				.setTitle("Call started")
				.setBody("A group call has started.")
				.build());

		assertThat(response.getOutcome()).isEqualTo(CreateNotificationOutcome.SUPPRESSED_BY_PREFERENCE);
		assertThat(response.getNotificationId()).isEmpty();
	}

	@Test
	void rejectsMissingRecipientUserId() {
		assertThatThrownBy(() -> stub.createNotification(CreateNotificationRequest.newBuilder()
				.setType(NotificationType.REPORT_DECISION)
				.setTitle("Report resolved")
				.setBody("Your report was reviewed.")
				.build()))
				.isInstanceOf(StatusRuntimeException.class)
				.extracting(ex -> ((StatusRuntimeException) ex).getStatus().getCode())
				.isEqualTo(Status.Code.INVALID_ARGUMENT);
		verifyNoInteractions(notificationService);
	}

	@Test
	void rejectsInvalidRecipientUuid() {
		assertThatThrownBy(() -> stub.createNotification(CreateNotificationRequest.newBuilder()
				.setRecipientUserId("not-a-uuid")
				.setType(NotificationType.REPORT_DECISION)
				.setTitle("Report resolved")
				.setBody("Your report was reviewed.")
				.build()))
				.isInstanceOf(StatusRuntimeException.class)
				.extracting(ex -> ((StatusRuntimeException) ex).getStatus().getCode())
				.isEqualTo(Status.Code.INVALID_ARGUMENT);
		verifyNoInteractions(notificationService);
	}

	@Test
	void rejectsUnspecifiedNotificationType() {
		assertThatThrownBy(() -> stub.createNotification(CreateNotificationRequest.newBuilder()
				.setRecipientUserId(UUID.randomUUID().toString())
				.setType(NotificationType.NOTIFICATION_TYPE_UNSPECIFIED)
				.setTitle("Title")
				.setBody("Body")
				.build()))
				.isInstanceOf(StatusRuntimeException.class)
				.extracting(ex -> ((StatusRuntimeException) ex).getStatus().getCode())
				.isEqualTo(Status.Code.INVALID_ARGUMENT);
		verifyNoInteractions(notificationService);
	}

	@Test
	void rejectsUnrecognizedNotificationTypeValue() {
		assertThatThrownBy(() -> stub.createNotification(CreateNotificationRequest.newBuilder()
				.setRecipientUserId(UUID.randomUUID().toString())
				.setTypeValue(999)
				.setTitle("Title")
				.setBody("Body")
				.build()))
				.isInstanceOf(StatusRuntimeException.class)
				.extracting(ex -> ((StatusRuntimeException) ex).getStatus().getCode())
				.isEqualTo(Status.Code.INVALID_ARGUMENT);
		verifyNoInteractions(notificationService);
	}

	@Test
	void rejectsUnrecognizedReferenceTypeValue() {
		assertThatThrownBy(() -> stub.createNotification(CreateNotificationRequest.newBuilder()
				.setRecipientUserId(UUID.randomUUID().toString())
				.setType(NotificationType.GROUP_MEMBER_ADDED)
				.setReferenceTypeValue(999)
				.setTitle("Title")
				.setBody("Body")
				.build()))
				.isInstanceOf(StatusRuntimeException.class)
				.extracting(ex -> ((StatusRuntimeException) ex).getStatus().getCode())
				.isEqualTo(Status.Code.INVALID_ARGUMENT);
		verifyNoInteractions(notificationService);
	}

	@Test
	void rejectsMissingTitleOrBody() {
		assertThatThrownBy(() -> stub.createNotification(CreateNotificationRequest.newBuilder()
				.setRecipientUserId(UUID.randomUUID().toString())
				.setType(NotificationType.GROUP_MEMBER_ADDED)
				.setTitle("   ")
				.setBody("Body")
				.build()))
				.isInstanceOf(StatusRuntimeException.class)
				.extracting(ex -> ((StatusRuntimeException) ex).getStatus().getCode())
				.isEqualTo(Status.Code.INVALID_ARGUMENT);

		assertThatThrownBy(() -> stub.createNotification(CreateNotificationRequest.newBuilder()
				.setRecipientUserId(UUID.randomUUID().toString())
				.setType(NotificationType.GROUP_MEMBER_ADDED)
				.setTitle("Title")
				.setBody("")
				.build()))
				.isInstanceOf(StatusRuntimeException.class)
				.extracting(ex -> ((StatusRuntimeException) ex).getStatus().getCode())
				.isEqualTo(Status.Code.INVALID_ARGUMENT);
		verifyNoInteractions(notificationService);
	}

	@Test
	void mapsConstraintViolationToInvalidArgument() {
		when(notificationService.createNotificationWithOutcome(any(CreateNotificationCommand.class)))
				.thenThrow(new ConstraintViolationException("validation failed", Set.of()));

		assertThatThrownBy(() -> stub.createNotification(CreateNotificationRequest.newBuilder()
				.setRecipientUserId(UUID.randomUUID().toString())
				.setType(NotificationType.GROUP_MEMBER_ADDED)
				.setTitle("Title")
				.setBody("Body")
				.build()))
				.isInstanceOf(StatusRuntimeException.class)
				.extracting(ex -> ((StatusRuntimeException) ex).getStatus().getCode())
				.isEqualTo(Status.Code.INVALID_ARGUMENT);
	}

	@Test
	void mapsDatabaseFailureToInternalWithoutLeakingDetails() {
		when(notificationService.createNotificationWithOutcome(any(CreateNotificationCommand.class)))
				.thenThrow(new DataRetrievalFailureException("jdbc:postgresql://secret-host/db"));

		assertThatThrownBy(() -> stub.createNotification(CreateNotificationRequest.newBuilder()
				.setRecipientUserId(UUID.randomUUID().toString())
				.setType(NotificationType.GROUP_MEMBER_ADDED)
				.setTitle("Title")
				.setBody("Body")
				.build()))
				.isInstanceOf(StatusRuntimeException.class)
				.satisfies(ex -> {
					Status status = ((StatusRuntimeException) ex).getStatus();
					assertThat(status.getCode()).isEqualTo(Status.Code.INTERNAL);
					assertThat(status.getDescription()).doesNotContain("secret-host");
				});
	}

	private static NotificationResponse sampleResponse(
			UUID id,
			UUID recipientId,
			UUID actorId,
			com.circleup.notification.entity.NotificationType type,
			Instant createdAt
	) {
		return new NotificationResponse(
				id,
				actorId,
				type,
				"Title",
				"Body",
				null,
				null,
				null,
				false,
				null,
				createdAt
		);
	}
}
