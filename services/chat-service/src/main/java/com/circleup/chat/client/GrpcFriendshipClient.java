package com.circleup.chat.client;

import java.io.File;
import java.time.Duration;
import java.util.Arrays;
import java.util.Objects;
import java.util.UUID;
import java.util.concurrent.TimeUnit;

import javax.net.ssl.SSLException;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.core.env.Environment;
import org.springframework.stereotype.Component;

import com.circleup.grpc.user.v1.FriendshipCheckRequest;
import com.circleup.grpc.user.v1.FriendshipCheckResponse;
import com.circleup.grpc.user.v1.UserServiceGrpc;

import io.grpc.ManagedChannel;
import io.grpc.StatusRuntimeException;
import io.grpc.netty.shaded.io.grpc.netty.GrpcSslContexts;
import io.grpc.netty.shaded.io.grpc.netty.NettyChannelBuilder;
import io.grpc.netty.shaded.io.netty.handler.ssl.SslContext;
import jakarta.annotation.PreDestroy;

/**
 * mTLS gRPC client for User Service {@code CheckFriendship}.
 * Requires {@code are_friends=true} and {@code status="FRIENDS"} and fails closed on any error.
 */
@Component
@ConditionalOnProperty(name = "circleup.user-service.grpc.enabled", havingValue = "true")
public class GrpcFriendshipClient implements FriendshipClient {

	private static final Logger log = LoggerFactory.getLogger(GrpcFriendshipClient.class);

	private final ManagedChannel channel;
	private final UserServiceGrpc.UserServiceBlockingStub stub;
	private final Duration deadline;
	private final boolean ownsChannel;

	@Autowired
	public GrpcFriendshipClient(
			@Value("${circleup.user-service.grpc.target:circleup-user:9091}") String target,
			@Value("${circleup.user-service.grpc.tls-enabled:true}") boolean tlsEnabled,
			@Value("${circleup.user-service.grpc.cert-chain-path:}") String certChainPath,
			@Value("${circleup.user-service.grpc.private-key-path:}") String privateKeyPath,
			@Value("${circleup.user-service.grpc.trust-cert-path:}") String trustCertPath,
			@Value("${circleup.user-service.grpc.server-authority-override:}") String authorityOverride,
			@Value("${circleup.user-service.grpc.deadline:3s}") Duration deadline,
			Environment environment) {
		if (target == null || target.isBlank()) {
			throw new IllegalStateException("circleup.user-service.grpc.target must not be blank");
		}
		if (deadline == null || deadline.isNegative() || deadline.isZero()) {
			throw new IllegalStateException("circleup.user-service.grpc.deadline must be positive");
		}
		boolean isProd = Arrays.asList(environment.getActiveProfiles()).contains("prod");
		if (!tlsEnabled && isProd) {
			throw new IllegalStateException("Plaintext gRPC is forbidden when the 'prod' profile is active.");
		}

		NettyChannelBuilder builder = NettyChannelBuilder.forTarget(target.trim());
		if (tlsEnabled) {
			builder.sslContext(buildMtlsSslContext(certChainPath, privateKeyPath, trustCertPath));
		} else {
			log.warn("Chat Service Friendship gRPC client connecting WITHOUT TLS (non-production only)");
			builder.usePlaintext();
		}
		if (authorityOverride != null && !authorityOverride.isBlank()) {
			builder.overrideAuthority(authorityOverride.trim());
		}

		this.channel = builder.build();
		this.stub = UserServiceGrpc.newBlockingStub(this.channel);
		this.deadline = deadline;
		this.ownsChannel = true;
		log.info("Initialized Chat Service User Friendship gRPC client targeting {} (tls={})", target.trim(), tlsEnabled);
	}

	GrpcFriendshipClient(ManagedChannel channel, Duration deadline) {
		this.channel = Objects.requireNonNull(channel, "channel must not be null");
		this.stub = UserServiceGrpc.newBlockingStub(channel);
		this.deadline = Objects.requireNonNull(deadline, "deadline must not be null");
		this.ownsChannel = false;
	}

	@Override
	public boolean areFriends(UUID userId1, UUID userId2) {
		Objects.requireNonNull(userId1, "userId1 must not be null");
		Objects.requireNonNull(userId2, "userId2 must not be null");
		if (userId1.equals(userId2)) {
			return false;
		}
		try {
			FriendshipCheckResponse response = stub
					.withDeadlineAfter(deadline.toMillis(), TimeUnit.MILLISECONDS)
					.checkFriendship(FriendshipCheckRequest.newBuilder()
							.setUserId1(userId1.toString())
							.setUserId2(userId2.toString())
							.build());
			return response.getAreFriends() && "FRIENDS".equals(response.getStatus());
		} catch (StatusRuntimeException ex) {
			log.warn("User Service gRPC friendship check failed (status={})", ex.getStatus().getCode());
			throw new FriendshipVerificationUnavailableException("Unable to verify friendship status at this time.", ex);
		} catch (RuntimeException ex) {
			log.warn("User Service gRPC friendship check failed ({})", ex.getClass().getSimpleName());
			throw new FriendshipVerificationUnavailableException("Unable to verify friendship status at this time.", ex);
		}
	}

	private static SslContext buildMtlsSslContext(String certChainPath, String privateKeyPath, String trustCertPath) {
		File certChain = requireReadableFile(certChainPath, "circleup.user-service.grpc.cert-chain-path");
		File privateKey = requireReadableFile(privateKeyPath, "circleup.user-service.grpc.private-key-path");
		File trustCert = requireReadableFile(trustCertPath, "circleup.user-service.grpc.trust-cert-path");
		try {
			return GrpcSslContexts.forClient()
					.keyManager(certChain, privateKey)
					.trustManager(trustCert)
					.protocols("TLSv1.3", "TLSv1.2")
					.build();
		} catch (SSLException ex) {
			throw new IllegalStateException("Failed to configure mTLS SSLContext for Chat Service friendship client", ex);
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
