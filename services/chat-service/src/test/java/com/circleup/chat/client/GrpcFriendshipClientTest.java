package com.circleup.chat.client;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.time.Duration;
import java.util.UUID;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.mock.env.MockEnvironment;

import com.circleup.grpc.user.v1.FriendshipCheckRequest;
import com.circleup.grpc.user.v1.FriendshipCheckResponse;
import com.circleup.grpc.user.v1.UserServiceGrpc;

import io.grpc.ManagedChannel;
import io.grpc.Server;
import io.grpc.Status;
import io.grpc.inprocess.InProcessChannelBuilder;
import io.grpc.inprocess.InProcessServerBuilder;
import io.grpc.stub.StreamObserver;

class GrpcFriendshipClientTest {

	private Server server;
	private ManagedChannel channel;

	@AfterEach
	void tearDown() {
		if (channel != null) channel.shutdownNow();
		if (server != null) server.shutdownNow();
	}

	private GrpcFriendshipClient createClient(UserServiceGrpc.UserServiceImplBase impl) throws Exception {
		String name = InProcessServerBuilder.generateName();
		server = InProcessServerBuilder.forName(name).directExecutor().addService(impl).build().start();
		channel = InProcessChannelBuilder.forName(name).directExecutor().build();
		return new GrpcFriendshipClient(channel, Duration.ofSeconds(2));
	}

	@Test
	void returnsTrueOnlyForAcceptedFriends() throws Exception {
		UUID u1 = UUID.randomUUID();
		UUID u2 = UUID.randomUUID();
		UUID u3 = UUID.randomUUID();
		GrpcFriendshipClient client = createClient(new UserServiceGrpc.UserServiceImplBase() {
			@Override
			public void checkFriendship(FriendshipCheckRequest req, StreamObserver<FriendshipCheckResponse> obs) {
				boolean friends = u1.toString().equals(req.getUserId1()) && u2.toString().equals(req.getUserId2());
				obs.onNext(FriendshipCheckResponse.newBuilder()
						.setUserId1(req.getUserId1())
						.setUserId2(req.getUserId2())
						.setAreFriends(friends)
						.setStatus(friends ? "FRIENDS" : "NONE")
						.build());
				obs.onCompleted();
			}
		});

		assertTrue(client.areFriends(u1, u2));
		assertFalse(client.areFriends(u1, u3));
		assertFalse(client.areFriends(u1, u1));
	}

	@Test
	void failsClosedOnGrpcErrorAndFailClosedBean() throws Exception {
		GrpcFriendshipClient down = createClient(new UserServiceGrpc.UserServiceImplBase() {
			@Override
			public void checkFriendship(FriendshipCheckRequest req, StreamObserver<FriendshipCheckResponse> obs) {
				obs.onError(Status.UNAVAILABLE.withDescription("down").asRuntimeException());
			}
		});
		assertThrows(FriendshipVerificationUnavailableException.class,
				() -> down.areFriends(UUID.randomUUID(), UUID.randomUUID()));

		FailClosedFriendshipClient fallback = new FailClosedFriendshipClient();
		assertThrows(FriendshipVerificationUnavailableException.class,
				() -> fallback.areFriends(UUID.randomUUID(), UUID.randomUUID()));
	}

	@Test
	void refusesPlaintextInProd() {
		MockEnvironment env = new MockEnvironment();
		env.setActiveProfiles("prod");
		assertThrows(IllegalStateException.class, () -> new GrpcFriendshipClient(
				"circleup-user:9091", false, "", "", "", "", Duration.ofSeconds(3), env));
	}
}
