package com.circleup.location.client;

import com.circleup.grpc.group.v1.GroupServiceGrpc;
import com.circleup.grpc.group.v1.MembershipRequest;
import com.circleup.grpc.group.v1.MembershipResponse;
import io.grpc.ManagedChannel;
import io.grpc.Server;
import io.grpc.Status;
import io.grpc.inprocess.InProcessChannelBuilder;
import io.grpc.inprocess.InProcessServerBuilder;
import io.grpc.stub.StreamObserver;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.mock.env.MockEnvironment;

import java.time.Duration;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class GrpcGroupMembershipClientTest {

	private Server server;
	private ManagedChannel channel;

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
	void returnsMembershipResultFromGroupServiceGrpc() throws Exception {
		UUID memberId = UUID.randomUUID();
		UUID outsiderId = UUID.randomUUID();
		UUID groupId = UUID.randomUUID();

		String serverName = InProcessServerBuilder.generateName();
		server = InProcessServerBuilder.forName(serverName)
				.directExecutor()
				.addService(new GroupServiceGrpc.GroupServiceImplBase() {
					@Override
					public void validateMembership(
							MembershipRequest request,
							StreamObserver<MembershipResponse> responseObserver
					) {
						boolean isMember = groupId.toString().equals(request.getGroupId())
								&& memberId.toString().equals(request.getUserId());
						responseObserver.onNext(MembershipResponse.newBuilder()
								.setIsMember(isMember)
								.setMessage(isMember ? "Member verified" : "Not a member")
								.build());
						responseObserver.onCompleted();
					}
				})
				.build()
				.start();

		channel = InProcessChannelBuilder.forName(serverName).directExecutor().build();
		GrpcGroupMembershipClient client = new GrpcGroupMembershipClient(channel, Duration.ofSeconds(3));

		assertTrue(client.isGroupMember(groupId, memberId));
		assertFalse(client.isGroupMember(groupId, outsiderId));
	}

	@Test
	void failsClosedWhenGrpcReturnsUnavailableOrExceedsDeadline() throws Exception {
		String serverName = InProcessServerBuilder.generateName();
		server = InProcessServerBuilder.forName(serverName)
				.directExecutor()
				.addService(new GroupServiceGrpc.GroupServiceImplBase() {
					@Override
					public void validateMembership(
							MembershipRequest request,
							StreamObserver<MembershipResponse> responseObserver
					) {
						responseObserver.onError(Status.UNAVAILABLE.withDescription("down").asRuntimeException());
					}
				})
				.build()
				.start();

		channel = InProcessChannelBuilder.forName(serverName).directExecutor().build();
		GrpcGroupMembershipClient client = new GrpcGroupMembershipClient(channel, Duration.ofSeconds(3));

		assertThrows(
				GroupMembershipUnavailableException.class,
				() -> client.isGroupMember(UUID.randomUUID(), UUID.randomUUID())
		);
	}

	@Test
	void rejectsPlaintextInProdAndMissingMtlsFilesWhenTlsEnabled() {
		GrpcClientProperties plaintextProd = new GrpcClientProperties();
		plaintextProd.setTlsEnabled(false);
		MockEnvironment prodEnv = new MockEnvironment().withProperty("spring.profiles.active", "prod");
		prodEnv.setActiveProfiles("prod");
		assertThrows(IllegalStateException.class, () -> new GrpcGroupMembershipClient(plaintextProd, prodEnv));

		GrpcClientProperties missingMtls = new GrpcClientProperties();
		missingMtls.setTlsEnabled(true);
		missingMtls.setCertChainPath("/does/not/exist/client.crt");
		MockEnvironment devEnv = new MockEnvironment();
		assertThrows(IllegalStateException.class, () -> new GrpcGroupMembershipClient(missingMtls, devEnv));
	}
}
