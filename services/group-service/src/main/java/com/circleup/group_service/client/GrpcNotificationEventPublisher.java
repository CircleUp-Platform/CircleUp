package com.circleup.group_service.client;

import java.io.File;
import java.util.EnumSet;
import java.util.Set;
import java.util.concurrent.ThreadLocalRandom;
import java.util.concurrent.TimeUnit;

import javax.net.ssl.SSLException;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import com.circleup.grpc.notification.v1.CreateNotificationRequest;
import com.circleup.grpc.notification.v1.CreateNotificationResponse;
import com.circleup.grpc.notification.v1.NotificationServiceGrpc;

import io.grpc.ManagedChannel;
import io.grpc.Status;
import io.grpc.StatusRuntimeException;
import io.grpc.netty.shaded.io.grpc.netty.GrpcSslContexts;
import io.grpc.netty.shaded.io.grpc.netty.NettyChannelBuilder;
import io.grpc.netty.shaded.io.netty.handler.ssl.SslContext;
import jakarta.annotation.PreDestroy;

/**
 * Post-commit, fail-open synchronous gRPC + mTLS publisher for Group Service notifications.
 *
 * Contract:
 * - Deadline: 1500 ms default per attempt.
 * - Max attempts: 2 (1 initial + 1 retry).
 * - Retry backoff: 150-250 ms jittered delay strictly for UNAVAILABLE, DEADLINE_EXCEEDED,
 *   INTERNAL, RESOURCE_EXHAUSTED.
 * - Never retries INVALID_ARGUMENT, UNAUTHENTICATED, PERMISSION_DENIED,
 *   FAILED_PRECONDITION, UNIMPLEMENTED.
 * - Never throws into the caller (core Group/Invitation writes remain successful).
 */
@Component
public class GrpcNotificationEventPublisher implements NotificationEventPublisher {

    private static final Logger log = LoggerFactory.getLogger(GrpcNotificationEventPublisher.class);
    static final int MAX_ATTEMPTS = 2;
    static final long RETRY_MIN_BACKOFF_MS = 150L;
    static final long RETRY_MAX_BACKOFF_MS = 250L;
    static final Set<Status.Code> RETRYABLE_CODES = EnumSet.of(
            Status.Code.UNAVAILABLE,
            Status.Code.DEADLINE_EXCEEDED,
            Status.Code.INTERNAL,
            Status.Code.RESOURCE_EXHAUSTED
    );

    private final NotificationClientProperties properties;
    private final Sleeper sleeper;
    private volatile ManagedChannel managedChannel;
    private volatile NotificationServiceGrpc.NotificationServiceBlockingStub stub;

    @FunctionalInterface
    interface Sleeper {
        void sleep(long millis) throws InterruptedException;
    }

    @Autowired
    public GrpcNotificationEventPublisher(NotificationClientProperties properties) {
        this(properties, null, Thread::sleep);
    }

    GrpcNotificationEventPublisher(
            NotificationClientProperties properties,
            NotificationServiceGrpc.NotificationServiceBlockingStub stub,
            Sleeper sleeper
    ) {
        this.properties = properties;
        this.stub = stub;
        this.sleeper = sleeper != null ? sleeper : Thread::sleep;
    }

    @Override
    public void publishAfterCommit(NotificationPayload payload) {
        if (payload == null) {
            return;
        }
        if (TransactionSynchronizationManager.isSynchronizationActive()) {
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCommit() {
                    publish(payload);
                }
            });
            return;
        }
        publish(payload);
    }

    @Override
    public void publish(NotificationPayload payload) {
        if (payload == null || !properties.isEnabled()) {
            return;
        }
        if (isBlank(payload.recipientUserId())) {
            log.warn("Skipping notification with missing recipient (type={}, dedupKey={})",
                    payload.type(), payload.dedupKey());
            return;
        }
        if (payload.recipientUserId().equals(payload.actorUserId())) {
            log.debug("Skipping self-notification for actor (type={}, dedupKey={})",
                    payload.type(), payload.dedupKey());
            return;
        }

        NotificationServiceGrpc.NotificationServiceBlockingStub activeStub;
        try {
            activeStub = resolveStub();
        } catch (RuntimeException ex) {
            log.error("Notification gRPC client unavailable (type={}, dedupKey={}): {}",
                    payload.type(), payload.dedupKey(), ex.getMessage());
            return;
        }

        CreateNotificationRequest request = buildRequest(payload);
        long deadlineMs = properties.getDeadline() != null
                ? Math.max(1L, properties.getDeadline().toMillis())
                : 1500L;

        for (int attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
            try {
                CreateNotificationResponse response = activeStub
                        .withDeadlineAfter(deadlineMs, TimeUnit.MILLISECONDS)
                        .createNotification(request);
                log.debug("Notification delivered (type={}, outcome={}, dedupKey={})",
                        payload.type(), response.getOutcome(), payload.dedupKey());
                return;
            } catch (StatusRuntimeException ex) {
                Status.Code code = ex.getStatus().getCode();
                boolean canRetry = attempt < MAX_ATTEMPTS && RETRYABLE_CODES.contains(code);
                if (!canRetry) {
                    log.warn("Notification delivery failed without further retry (type={}, code={}, attempt={}, dedupKey={})",
                            payload.type(), code, attempt, payload.dedupKey());
                    return;
                }
                log.warn("Transient notification delivery error; retrying once (type={}, code={}, dedupKey={})",
                        payload.type(), code, payload.dedupKey());
                if (!backoff()) {
                    return;
                }
            } catch (RuntimeException ex) {
                log.warn("Unexpected notification delivery error (type={}, dedupKey={})",
                        payload.type(), payload.dedupKey());
                return;
            }
        }
    }

    private CreateNotificationRequest buildRequest(NotificationPayload payload) {
        CreateNotificationRequest.Builder builder = CreateNotificationRequest.newBuilder()
                .setRecipientUserId(payload.recipientUserId().trim())
                .setType(payload.type())
                .setTitle(payload.title())
                .setBody(payload.body());

        if (!isBlank(payload.actorUserId())) {
            builder.setActorUserId(payload.actorUserId().trim());
        }
        if (payload.referenceType() != null) {
            builder.setReferenceType(payload.referenceType());
        }
        if (!isBlank(payload.referenceId())) {
            builder.setReferenceId(payload.referenceId().trim());
        }
        if (!isBlank(payload.groupId())) {
            builder.setGroupId(payload.groupId().trim());
        }
        if (!isBlank(payload.dedupKey())) {
            builder.setDedupKey(payload.dedupKey().trim());
        }
        return builder.build();
    }

    private boolean backoff() {
        long delayMs = ThreadLocalRandom.current().nextLong(RETRY_MIN_BACKOFF_MS, RETRY_MAX_BACKOFF_MS + 1);
        try {
            sleeper.sleep(delayMs);
            return true;
        } catch (InterruptedException ex) {
            Thread.currentThread().interrupt();
            log.warn("Notification retry backoff interrupted");
            return false;
        }
    }

    private NotificationServiceGrpc.NotificationServiceBlockingStub resolveStub() {
        NotificationServiceGrpc.NotificationServiceBlockingStub current = this.stub;
        if (current != null) {
            return current;
        }
        synchronized (this) {
            if (this.stub != null) {
                return this.stub;
            }
            NettyChannelBuilder builder = NettyChannelBuilder.forTarget(properties.getTarget());
            if (!isBlank(properties.getServerAuthorityOverride())) {
                builder.overrideAuthority(properties.getServerAuthorityOverride().trim());
            }
            if (properties.isTlsEnabled()) {
                builder.sslContext(buildMtlsSslContext(properties));
            } else {
                builder.usePlaintext();
            }
            ManagedChannel channel = builder.build();
            this.managedChannel = channel;
            this.stub = NotificationServiceGrpc.newBlockingStub(channel);
            return this.stub;
        }
    }

    private static SslContext buildMtlsSslContext(NotificationClientProperties props) {
        File certChain = requireReadableFile(props.getCertChainPath(), "circleup.notification-service.grpc.cert-chain-path");
        File privateKey = requireReadableFile(props.getPrivateKeyPath(), "circleup.notification-service.grpc.private-key-path");
        File trustCert = requireReadableFile(props.getTrustCertPath(), "circleup.notification-service.grpc.trust-cert-path");
        try {
            return GrpcSslContexts.forClient()
                    .trustManager(trustCert)
                    .keyManager(certChain, privateKey)
                    .protocols("TLSv1.3", "TLSv1.2")
                    .build();
        } catch (SSLException ex) {
            throw new IllegalStateException("Failed to configure mTLS SSLContext for Notification gRPC client", ex);
        }
    }

    private static File requireReadableFile(String path, String propertyName) {
        if (isBlank(path)) {
            throw new IllegalStateException("Required mTLS file path is not configured: " + propertyName);
        }
        File file = new File(path.trim());
        if (!file.isFile() || !file.canRead()) {
            throw new IllegalStateException("Required mTLS file is missing or unreadable for " + propertyName);
        }
        return file;
    }

    private static boolean isBlank(String value) {
        return value == null || value.trim().isEmpty();
    }

    @PreDestroy
    void shutdown() {
        ManagedChannel channel = this.managedChannel;
        if (channel != null) {
            channel.shutdownNow();
        }
    }
}
