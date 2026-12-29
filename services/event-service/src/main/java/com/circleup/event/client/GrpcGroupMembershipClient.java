package com.circleup.event.client;

import java.io.File;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Objects;
import java.util.UUID;
import java.util.concurrent.TimeUnit;

import javax.net.ssl.SSLException;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;

import com.circleup.event.config.GroupServiceGrpcProperties;
import com.circleup.grpc.group.v1.GroupServiceGrpc;
import com.circleup.grpc.group.v1.ListGroupMemberIdsRequest;
import com.circleup.grpc.group.v1.ListGroupMemberIdsResponse;
import com.circleup.grpc.group.v1.MembershipRequest;
import com.circleup.grpc.group.v1.MembershipResponse;

import io.grpc.ManagedChannel;
import io.grpc.Status;
import io.grpc.StatusRuntimeException;
import io.grpc.netty.shaded.io.grpc.netty.GrpcSslContexts;
import io.grpc.netty.shaded.io.grpc.netty.NettyChannelBuilder;
import io.grpc.netty.shaded.io.netty.handler.ssl.SslContext;
import jakarta.annotation.PreDestroy;

/**
 * gRPC + mTLS client verifying group membership, ownership, and member rosters against Group Service.
 * Fails closed on any transport, deadline, or identity error.
 */
@Component
@ConditionalOnProperty(name = "circleup.group-service.transport", havingValue = "grpc")
public class GrpcGroupMembershipClient implements GroupMembershipClient {

    private static final Logger log = LoggerFactory.getLogger(GrpcGroupMembershipClient.class);

    private final ManagedChannel channel;
    private final GroupServiceGrpc.GroupServiceBlockingStub blockingStub;
    private final Duration deadline;
    private final boolean ownsChannel;

    @Autowired
    public GrpcGroupMembershipClient(GroupServiceGrpcProperties properties) {
        Objects.requireNonNull(properties, "properties must not be null");
        validateDeadline(properties.getDeadline());

        String target = properties.getTarget();
        if (target == null || target.isBlank()) {
            throw new IllegalStateException("circleup.group-service.grpc.target must not be blank");
        }

        NettyChannelBuilder builder = NettyChannelBuilder.forTarget(target.trim());
        if (properties.isTlsEnabled()) {
            builder.sslContext(buildMtlsSslContext(properties));
        } else {
            log.warn("Event Service Group gRPC client connecting WITHOUT TLS (non-production only)");
            builder.usePlaintext();
        }

        String authorityOverride = properties.getServerAuthorityOverride();
        if (authorityOverride != null && !authorityOverride.isBlank()) {
            builder.overrideAuthority(authorityOverride.trim());
        }

        this.channel = builder.build();
        this.blockingStub = GroupServiceGrpc.newBlockingStub(this.channel);
        this.deadline = properties.getDeadline();
        this.ownsChannel = true;
        log.info("Initialized Event Service Group gRPC client targeting {} (tls={})",
                target.trim(), properties.isTlsEnabled());
    }

    GrpcGroupMembershipClient(ManagedChannel channel, Duration deadline) {
        this.channel = Objects.requireNonNull(channel, "channel must not be null");
        validateDeadline(deadline);
        this.blockingStub = GroupServiceGrpc.newBlockingStub(channel);
        this.deadline = deadline;
        this.ownsChannel = false;
    }

    @Override
    public boolean isGroupMember(UUID groupId, UUID userId) {
        MembershipResponse response = validate(groupId, userId);
        return response != null && response.getIsMember();
    }

    @Override
    public boolean isGroupOwner(UUID groupId, UUID userId) {
        MembershipResponse response = validate(groupId, userId);
        if (response == null || !response.getIsMember()) {
            return false;
        }
        return response.getIsOwner() || "OWNER".equalsIgnoreCase(response.getRole().trim());
    }

    @Override
    public List<UUID> listGroupMemberIds(UUID groupId, UUID actorUserId) {
        Objects.requireNonNull(groupId, "Group ID must not be null");
        Objects.requireNonNull(actorUserId, "User ID must not be null");

        ListGroupMemberIdsRequest request = ListGroupMemberIdsRequest.newBuilder()
                .setGroupId(groupId.toString())
                .build();

        try {
            ListGroupMemberIdsResponse response = blockingStub
                    .withDeadlineAfter(deadline.toMillis(), TimeUnit.MILLISECONDS)
                    .listGroupMemberIds(request);
            if (response == null || response.getMemberUserIdsList().isEmpty()) {
                return List.of();
            }
            List<UUID> ids = new ArrayList<>();
            for (String rawId : response.getMemberUserIdsList()) {
                try {
                    ids.add(UUID.fromString(rawId.trim()));
                } catch (IllegalArgumentException ignored) {
                    log.debug("Ignoring malformed member UUID from Group Service (group={})", groupId);
                }
            }
            return ids.stream().distinct().toList();
        } catch (StatusRuntimeException ex) {
            log.warn("Group Service gRPC member-list lookup failed (status={}, group={})",
                    ex.getStatus().getCode(), groupId);
            return List.of();
        } catch (RuntimeException ex) {
            log.warn("Group Service gRPC member-list lookup failed unexpectedly ({}, group={})",
                    ex.getClass().getSimpleName(), groupId);
            return List.of();
        }
    }

    private MembershipResponse validate(UUID groupId, UUID userId) {
        Objects.requireNonNull(groupId, "Group ID must not be null");
        Objects.requireNonNull(userId, "User ID must not be null");

        MembershipRequest request = MembershipRequest.newBuilder()
                .setGroupId(groupId.toString())
                .setUserId(userId.toString())
                .build();

        try {
            return blockingStub
                    .withDeadlineAfter(deadline.toMillis(), TimeUnit.MILLISECONDS)
                    .validateMembership(request);
        } catch (StatusRuntimeException ex) {
            Status.Code code = ex.getStatus().getCode();
            log.warn("Group Service gRPC membership check failed (status={}, group={})", code, groupId);
            throw new GroupMembershipUnavailableException(
                    "Group membership verification is currently unavailable.", ex);
        } catch (RuntimeException ex) {
            log.warn("Group Service gRPC membership check failed unexpectedly ({}, group={})",
                    ex.getClass().getSimpleName(), groupId);
            throw new GroupMembershipUnavailableException(
                    "Group membership verification is currently unavailable.", ex);
        }
    }

    static SslContext buildMtlsSslContext(GroupServiceGrpcProperties props) {
        File certChain = requireReadableFile(props.getCertChainPath(), "circleup.group-service.grpc.cert-chain-path");
        File privateKey = requireReadableFile(props.getPrivateKeyPath(), "circleup.group-service.grpc.private-key-path");
        File trustCert = requireReadableFile(props.getTrustCertPath(), "circleup.group-service.grpc.trust-cert-path");

        try {
            return GrpcSslContexts.forClient()
                    .keyManager(certChain, privateKey)
                    .trustManager(trustCert)
                    .protocols("TLSv1.3", "TLSv1.2")
                    .build();
        } catch (SSLException ex) {
            throw new IllegalStateException("Failed to configure mTLS SSLContext for Event Service Group gRPC client", ex);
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

    private static void validateDeadline(Duration deadline) {
        if (deadline == null || deadline.isNegative() || deadline.isZero()) {
            throw new IllegalStateException("circleup.group-service.grpc.deadline must be positive");
        }
    }

    @PreDestroy
    public void shutdown() {
        if (ownsChannel && !channel.isShutdown()) {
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
