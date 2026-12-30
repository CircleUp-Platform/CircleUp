package com.circleup.chat.client;

import java.util.UUID;

import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;

/**
 * Default fail-closed {@link FriendshipClient} used when User Service gRPC mTLS is disabled.
 * Direct conversations are never permitted without verified accepted friendship.
 */
@Component
@ConditionalOnProperty(name = "circleup.user-service.grpc.enabled", havingValue = "false", matchIfMissing = true)
public class FailClosedFriendshipClient implements FriendshipClient {

	@Override
	public boolean areFriends(UUID userId1, UUID userId2) {
		throw new FriendshipVerificationUnavailableException(
				"Unable to verify friendship status at this time.");
	}
}
