package com.circleup.user_service.client;

import java.io.File;
import java.time.Duration;
import java.util.Arrays;
import java.util.Set;
import java.util.concurrent.TimeUnit;

import javax.net.ssl.SSLException;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.env.Environment;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import com.circleup.grpc.notification.v1.CreateNotificationRequest;
import com.circleup.grpc.notification.v1.NotificationServiceGrpc;

import io.grpc.ManagedChannel;
import io.grpc.Status;
import io.grpc.StatusRuntimeException;
import io.grpc.netty.shaded.io.grpc.netty.GrpcSslContexts;
import io.grpc.netty.shaded.io.grpc.netty.NettyChannelBuilder;
import io.grpc.netty.shaded.io.netty.handler.ssl.SslContext;
import jakarta.annotation.PreDestroy;

/**
 * Fail-open, post-commit mTLS gRPC client publishing User Service notifications
 * (e.g. {@code FRIEND_REQUEST_RECEIVED}) to Notification Service (:9092).
 */
@Component
public class GrpcNotificationEventPublisher implements NotificationEventPublisher {

    private static final Logger log = LoggerFactory.getLogger(GrpcNotificationEventPublisher.class);
    private static final Set<Status.Code> RETRYABLE_CODES =
            Set.of(Status.Code.UNAVAILABLE, Status.Code.DEADLINE_EXCEEDED);

    private final boolean enabled;
    private final ManagedChannel channel;
    private final NotificationServiceGrpc.NotificationServiceBlockingStub stub;
    private final Duration deadline;
    private final boolean ownsChannel;

    @Autowired
    public GrpcNotificationEventPublisher(
            @Value("${circleup.notification-service.grpc.enabled:false}") boolean enabled,
            @Value("${circleup.notification-service.grpc.target:circleup-notification:9092}") String target,
            @Value("${circleup.notification-service.grpc.tls-enabled:true}") boolean tlsEnabled,
            @Value("${circleup.notification-service.grpc.cert-chain-path:}") String certChainPath,
            @Value("${circleup.notification-service.grpc.private-key-path:}") String privateKeyPath,
            @Value("${circleup.notification-service.grpc.trust-cert-path:}") String trustCertPath,
            @Value("${circleup.notification-service.grpc.server-authority-override:}") String authorityOverride,
            @Value("${circleup.notification-service.grpc.deadline:1500ms}") Duration deadline,
            Environment environment) {
        this.enabled = enabled;
        this.deadline = (deadline != null && !deadline.isNegative() && !deadline.isZero())
                ? deadline : Duration.ofMillis(1500);
        if (!enabled) {
            this.channel = null;
            this.stub = null;
            this.ownsChannel = false;
            log.info("User Service Notification gRPC publisher is disabled");
            return;
        }
        boolean isProd = Arrays.asList(environment.getActiveProfiles()).contains("prod");
        if (!tlsEnabled && isProd) {
            throw new IllegalStateException("Plaintext gRPC is forbidden when the 'prod' profile is active.");
        }

        NettyChannelBuilder builder = NettyChannelBuilder.forTarget(target.trim());
        if (tlsEnabled) {
            builder.sslContext(buildMtlsSslContext(certChainPath, privateKeyPath, trustCertPath));
        } else {
            log.warn("User Service Notification gRPC publisher connecting WITHOUT TLS (non-production only)");
            builder.usePlaintext();
        }
        if (authorityOverride != null && !authorityOverride.isBlank()) {
            builder.overrideAuthority(authorityOverride.trim());
        }
        this.channel = builder.build();
        this.stub = NotificationServiceGrpc.newBlockingStub(this.channel);
        this.ownsChannel = true;
        log.info("Initialized User Service Notification gRPC publisher targeting {} (tls={})",
                target.trim(), tlsEnabled);
    }

    GrpcNotificationEventPublisher(ManagedChannel channel, Duration deadline) {
        this.enabled = true;
        this.channel = channel;
        this.stub = NotificationServiceGrpc.newBlockingStub(channel);
        this.deadline = deadline;
        this.ownsChannel = false;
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
        } else {
            publish(payload);
        }
    }

    @Override
    public void publish(NotificationPayload payload) {
        if (!enabled || stub == null || payload == null) {
            return;
        }
        // Actor exclusion: never notify a user about their own action.
        if (payload.recipientUserId() == null || payload.recipientUserId().isBlank()
                || payload.recipientUserId().equals(payload.actorUserId())) {
            return;
        }

        CreateNotificationRequest.Builder req = CreateNotificationRequest.newBuilder()
                .setRecipientUserId(payload.recipientUserId())
                .setType(payload.type())
                .setTitle(payload.title())
                .setBody(payload.body());
        if (payload.actorUserId() != null && !payload.actorUserId().isBlank()) {
            req.setActorUserId(payload.actorUserId());
        }
        if (payload.referenceType() != null) {
            req.setReferenceType(payload.referenceType());
        }
        if (payload.referenceId() != null && !payload.referenceId().isBlank()) {
            req.setReferenceId(payload.referenceId());
        }
        if (payload.groupId() != null && !payload.groupId().isBlank()) {
            req.setGroupId(payload.groupId());
        }
        if (payload.dedupKey() != null && !payload.dedupKey().isBlank()) {
            req.setDedupKey(payload.dedupKey());
        }
        CreateNotificationRequest request = req.build();

        for (int attempt = 1; attempt <= 2; attempt++) {
            try {
                stub.withDeadlineAfter(deadline.toMillis(), TimeUnit.MILLISECONDS)
                        .createNotification(request);
                return;
            } catch (StatusRuntimeException ex) {
                Status.Code code = ex.getStatus().getCode();
                if (attempt == 1 && RETRYABLE_CODES.contains(code)) {
                    log.warn("Transient notification delivery error; retrying once (type={}, code={}, dedupKey={})",
                            payload.type(), code, payload.dedupKey());
                    continue;
                }
                log.warn("Notification delivery failed without further retry (type={}, code={}, attempt={}, dedupKey={})",
                        payload.type(), code, attempt, payload.dedupKey());
                return;
            } catch (RuntimeException ex) {
                log.warn("Notification delivery failed (type={}, error={}, dedupKey={})",
                        payload.type(), ex.getClass().getSimpleName(), payload.dedupKey());
                return;
            }
        }
    }

    private static SslContext buildMtlsSslContext(String certChainPath, String privateKeyPath, String trustCertPath) {
        File certChain = requireReadableFile(certChainPath, "circleup.notification-service.grpc.cert-chain-path");
        File privateKey = requireReadableFile(privateKeyPath, "circleup.notification-service.grpc.private-key-path");
        File trustCert = requireReadableFile(trustCertPath, "circleup.notification-service.grpc.trust-cert-path");
        try {
            return GrpcSslContexts.forClient()
                    .keyManager(certChain, privateKey)
                    .trustManager(trustCert)
                    .protocols("TLSv1.3", "TLSv1.2")
                    .build();
        } catch (SSLException ex) {
            throw new IllegalStateException("Failed to configure mTLS SSLContext for Notification gRPC publisher", ex);
        }
    }

    private static File requireReadableFile(String path, String propertyName) {
        if (path == null || path.isBlank()) {
            throw new IllegalStateException("Required mTLS file path is not configured: " + propertyName);
        }
        File file = new File(path.trim());
        if (!file.isFile() || !file.canRead()) {
            throw new IllegalStateException("Required mTLS file is missing or unreadable for " + propertyName);
        }
        return file;
    }

    @PreDestroy
    public void shutdown() {
        if (ownsChannel && channel != null && !channel.isShutdown()) {
            channel.shutdown();
            try {
                if (!channel.awaitTermination(5, TimeUnit.SECONDS)) {
                    channel.shutdownNow();
                }
            } catch (InterruptedException ex) {
                Thread.currentThread().interrupt();
                channel.shutdownNow();
            }
        }
    }
}
