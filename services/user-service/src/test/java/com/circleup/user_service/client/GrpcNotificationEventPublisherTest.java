package com.circleup.user_service.client;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;

import java.time.Duration;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicInteger;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;

import com.circleup.grpc.notification.v1.CreateNotificationOutcome;
import com.circleup.grpc.notification.v1.CreateNotificationRequest;
import com.circleup.grpc.notification.v1.CreateNotificationResponse;
import com.circleup.grpc.notification.v1.NotificationReferenceType;
import com.circleup.grpc.notification.v1.NotificationServiceGrpc;
import com.circleup.grpc.notification.v1.NotificationType;
import com.circleup.user_service.client.NotificationEventPublisher.NotificationPayload;

import io.grpc.ManagedChannel;
import io.grpc.Server;
import io.grpc.Status;
import io.grpc.inprocess.InProcessChannelBuilder;
import io.grpc.inprocess.InProcessServerBuilder;
import io.grpc.stub.StreamObserver;

class GrpcNotificationEventPublisherTest {

    private Server server;
    private ManagedChannel channel;

    @AfterEach
    void tearDown() {
        if (channel != null) channel.shutdownNow();
        if (server != null) server.shutdownNow();
    }

    private GrpcNotificationEventPublisher publisher(
            NotificationServiceGrpc.NotificationServiceImplBase impl) throws Exception {
        String name = InProcessServerBuilder.generateName();
        server = InProcessServerBuilder.forName(name).directExecutor().addService(impl).build().start();
        channel = InProcessChannelBuilder.forName(name).directExecutor().build();
        return new GrpcNotificationEventPublisher(channel, Duration.ofSeconds(2));
    }

    @Test
    void publishesFriendRequestNotificationAndExcludesActorAsRecipient() throws Exception {
        AtomicInteger calls = new AtomicInteger();
        GrpcNotificationEventPublisher pub = publisher(new NotificationServiceGrpc.NotificationServiceImplBase() {
            @Override
            public void createNotification(CreateNotificationRequest req,
                    StreamObserver<CreateNotificationResponse> obs) {
                calls.incrementAndGet();
                obs.onNext(CreateNotificationResponse.newBuilder()
                        .setOutcome(CreateNotificationOutcome.CREATED)
                        .setNotificationId(UUID.randomUUID().toString())
                        .build());
                obs.onCompleted();
            }
        });

        String actor = UUID.randomUUID().toString();
        String recipient = UUID.randomUUID().toString();

        // Self-notification suppressed
        pub.publish(new NotificationPayload(
                actor, actor, NotificationType.FRIEND_REQUEST_RECEIVED,
                "New friend request", "Self", NotificationReferenceType.FRIEND_REQUEST,
                UUID.randomUUID().toString(), null, "dedup-self"));
        assertEquals(0, calls.get());

        // Valid recipient receives notification
        pub.publishAfterCommit(new NotificationPayload(
                recipient, actor, NotificationType.FRIEND_REQUEST_RECEIVED,
                "New friend request", "Alice sent you a friend request.",
                NotificationReferenceType.FRIEND_REQUEST,
                UUID.randomUUID().toString(), null, "dedup-ok"));
        assertEquals(1, calls.get());
    }

    @Test
    void retriesOnceOnTransientUnavailableAndFailsOpen() throws Exception {
        AtomicInteger attempts = new AtomicInteger();
        GrpcNotificationEventPublisher pub = publisher(new NotificationServiceGrpc.NotificationServiceImplBase() {
            @Override
            public void createNotification(CreateNotificationRequest req,
                    StreamObserver<CreateNotificationResponse> obs) {
                attempts.incrementAndGet();
                obs.onError(Status.UNAVAILABLE.withDescription("down").asRuntimeException());
            }
        });

        assertDoesNotThrow(() -> pub.publish(new NotificationPayload(
                UUID.randomUUID().toString(), UUID.randomUUID().toString(),
                NotificationType.FRIEND_REQUEST_RECEIVED,
                "New friend request", "Alice sent you a friend request.",
                NotificationReferenceType.FRIEND_REQUEST,
                UUID.randomUUID().toString(), null, "dedup-fail")));
        assertEquals(2, attempts.get());
    }
}
