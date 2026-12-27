package com.circleup.group_service.client;

import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;
import org.mockito.ArgumentCaptor;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import com.circleup.group_service.client.NotificationEventPublisher.NotificationPayload;
import com.circleup.grpc.notification.v1.CreateNotificationOutcome;
import com.circleup.grpc.notification.v1.CreateNotificationRequest;
import com.circleup.grpc.notification.v1.CreateNotificationResponse;
import com.circleup.grpc.notification.v1.NotificationReferenceType;
import com.circleup.grpc.notification.v1.NotificationServiceGrpc;
import com.circleup.grpc.notification.v1.NotificationType;

import io.grpc.Status;
import io.grpc.StatusRuntimeException;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

class GrpcNotificationEventPublisherTest {

    private static NotificationClientProperties enabledProps() {
        NotificationClientProperties props = new NotificationClientProperties();
        props.setEnabled(true);
        props.setDeadline(Duration.ofMillis(1500));
        return props;
    }

    private static NotificationPayload samplePayload(String recipient, String actor, String dedupKey) {
        return new NotificationPayload(
                recipient,
                actor,
                NotificationType.GROUP_INVITATION,
                "Group invitation",
                "You were invited to Weekend Trip.",
                NotificationReferenceType.INVITATION,
                UUID.randomUUID().toString(),
                UUID.randomUUID().toString(),
                dedupKey
        );
    }

    private static NotificationServiceGrpc.NotificationServiceBlockingStub mockStub() {
        NotificationServiceGrpc.NotificationServiceBlockingStub stub =
                mock(NotificationServiceGrpc.NotificationServiceBlockingStub.class);
        when(stub.withDeadlineAfter(anyLong(), any())).thenReturn(stub);
        return stub;
    }

    @Test
    void publishesExactRequestFields() {
        NotificationServiceGrpc.NotificationServiceBlockingStub stub = mockStub();
        when(stub.createNotification(any(CreateNotificationRequest.class)))
                .thenReturn(CreateNotificationResponse.newBuilder()
                        .setOutcome(CreateNotificationOutcome.CREATED)
                        .setNotificationId(UUID.randomUUID().toString())
                        .build());

        GrpcNotificationEventPublisher publisher = new GrpcNotificationEventPublisher(enabledProps(), stub, ms -> { });
        String recipient = UUID.randomUUID().toString();
        String actor = UUID.randomUUID().toString();
        NotificationPayload payload = samplePayload(recipient, actor, "GROUP_INVITATION:inv-1:" + recipient);

        publisher.publish(payload);

        ArgumentCaptor<CreateNotificationRequest> captor = ArgumentCaptor.forClass(CreateNotificationRequest.class);
        verify(stub, times(1)).createNotification(captor.capture());
        CreateNotificationRequest sent = captor.getValue();
        assertThat(sent.getRecipientUserId()).isEqualTo(recipient);
        assertThat(sent.getActorUserId()).isEqualTo(actor);
        assertThat(sent.getType()).isEqualTo(NotificationType.GROUP_INVITATION);
        assertThat(sent.getTitle()).isEqualTo("Group invitation");
        assertThat(sent.getBody()).isEqualTo("You were invited to Weekend Trip.");
        assertThat(sent.getReferenceType()).isEqualTo(NotificationReferenceType.INVITATION);
        assertThat(sent.getReferenceId()).isEqualTo(payload.referenceId());
        assertThat(sent.getGroupId()).isEqualTo(payload.groupId());
        assertThat(sent.getDedupKey()).isEqualTo("GROUP_INVITATION:inv-1:" + recipient);
    }

    @Test
    void excludesActorSelfNotification() {
        NotificationServiceGrpc.NotificationServiceBlockingStub stub = mockStub();
        GrpcNotificationEventPublisher publisher = new GrpcNotificationEventPublisher(enabledProps(), stub, ms -> { });
        String userId = UUID.randomUUID().toString();

        publisher.publish(samplePayload(userId, userId, "GROUP_MEMBER_ADDED:inv-1:" + userId));

        verifyNoInteractions(stub);
    }

    @Test
    void doesNothingWhenDisabled() {
        NotificationClientProperties props = new NotificationClientProperties();
        props.setEnabled(false);
        NotificationServiceGrpc.NotificationServiceBlockingStub stub = mockStub();
        GrpcNotificationEventPublisher publisher = new GrpcNotificationEventPublisher(props, stub, ms -> { });

        publisher.publish(samplePayload(UUID.randomUUID().toString(), UUID.randomUUID().toString(), "k1"));

        verifyNoInteractions(stub);
    }

    @ParameterizedTest
    @EnumSource(value = Status.Code.class, names = {
            "UNAVAILABLE", "DEADLINE_EXCEEDED", "INTERNAL", "RESOURCE_EXHAUSTED"
    })
    void retriesOnceWithJitteredBackoffAndSameDedupKeyThenFailsOpen(Status.Code code) {
        NotificationServiceGrpc.NotificationServiceBlockingStub stub = mockStub();
        when(stub.createNotification(any(CreateNotificationRequest.class)))
                .thenThrow(new StatusRuntimeException(Status.fromCode(code)));

        List<Long> sleeps = new ArrayList<>();
        GrpcNotificationEventPublisher publisher =
                new GrpcNotificationEventPublisher(enabledProps(), stub, sleeps::add);
        String recipient = UUID.randomUUID().toString();
        String dedupKey = "GROUP_INVITATION:inv-retry:" + recipient;

        assertThatCode(() -> publisher.publish(samplePayload(recipient, UUID.randomUUID().toString(), dedupKey)))
                .doesNotThrowAnyException();

        ArgumentCaptor<CreateNotificationRequest> captor = ArgumentCaptor.forClass(CreateNotificationRequest.class);
        verify(stub, times(2)).createNotification(captor.capture());
        assertThat(captor.getAllValues())
                .extracting(CreateNotificationRequest::getDedupKey)
                .containsExactly(dedupKey, dedupKey);
        assertThat(sleeps).hasSize(1);
        assertThat(sleeps.get(0)).isBetween(150L, 250L);
    }

    @Test
    void succeedsOnSecondAttemptAfterTransientFailure() {
        NotificationServiceGrpc.NotificationServiceBlockingStub stub = mockStub();
        when(stub.createNotification(any(CreateNotificationRequest.class)))
                .thenThrow(new StatusRuntimeException(Status.UNAVAILABLE))
                .thenReturn(CreateNotificationResponse.newBuilder()
                        .setOutcome(CreateNotificationOutcome.DEDUPLICATED)
                        .build());

        GrpcNotificationEventPublisher publisher = new GrpcNotificationEventPublisher(enabledProps(), stub, ms -> { });
        publisher.publish(samplePayload(UUID.randomUUID().toString(), UUID.randomUUID().toString(), "k-ok"));

        verify(stub, times(2)).createNotification(any(CreateNotificationRequest.class));
    }

    @ParameterizedTest
    @EnumSource(value = Status.Code.class, names = {
            "INVALID_ARGUMENT", "UNAUTHENTICATED", "PERMISSION_DENIED", "FAILED_PRECONDITION", "UNIMPLEMENTED"
    })
    void neverRetriesNonRetryableErrorsAndFailsOpen(Status.Code code) {
        NotificationServiceGrpc.NotificationServiceBlockingStub stub = mockStub();
        when(stub.createNotification(any(CreateNotificationRequest.class)))
                .thenThrow(new StatusRuntimeException(Status.fromCode(code)));

        List<Long> sleeps = new ArrayList<>();
        GrpcNotificationEventPublisher publisher =
                new GrpcNotificationEventPublisher(enabledProps(), stub, sleeps::add);

        assertThatCode(() -> publisher.publish(
                samplePayload(UUID.randomUUID().toString(), UUID.randomUUID().toString(), "k-noretry")))
                .doesNotThrowAnyException();

        verify(stub, times(1)).createNotification(any(CreateNotificationRequest.class));
        assertThat(sleeps).isEmpty();
    }

    @Test
    void publishAfterCommitWaitsForCommitAndSkipsOnRollback() {
        NotificationServiceGrpc.NotificationServiceBlockingStub stub = mockStub();
        when(stub.createNotification(any(CreateNotificationRequest.class)))
                .thenReturn(CreateNotificationResponse.newBuilder()
                        .setOutcome(CreateNotificationOutcome.CREATED)
                        .build());
        GrpcNotificationEventPublisher publisher = new GrpcNotificationEventPublisher(enabledProps(), stub, ms -> { });
        NotificationPayload payload = samplePayload(UUID.randomUUID().toString(), UUID.randomUUID().toString(), "k-tx");

        // Rollback case: must NOT send
        TransactionSynchronizationManager.initSynchronization();
        try {
            publisher.publishAfterCommit(payload);
            verify(stub, never()).createNotification(any());
            for (TransactionSynchronization sync : TransactionSynchronizationManager.getSynchronizations()) {
                sync.afterCompletion(TransactionSynchronization.STATUS_ROLLED_BACK);
            }
            verify(stub, never()).createNotification(any());
        } finally {
            TransactionSynchronizationManager.clearSynchronization();
        }

        // Commit case: MUST send after commit
        TransactionSynchronizationManager.initSynchronization();
        try {
            publisher.publishAfterCommit(payload);
            verify(stub, never()).createNotification(any());
            for (TransactionSynchronization sync : TransactionSynchronizationManager.getSynchronizations()) {
                sync.afterCommit();
            }
            verify(stub, times(1)).createNotification(any());
        } finally {
            TransactionSynchronizationManager.clearSynchronization();
        }
    }
}
