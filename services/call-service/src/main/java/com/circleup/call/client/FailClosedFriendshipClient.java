package com.circleup.call.client;

import java.util.UUID;

import org.springframework.boot.autoconfigure.condition.ConditionalOnMissingBean;
import org.springframework.stereotype.Component;

@Component
@ConditionalOnMissingBean(FriendshipClient.class)
public class FailClosedFriendshipClient implements FriendshipClient {
	@Override
	public boolean areFriends(UUID userId1, UUID userId2) {
		throw new FriendshipVerificationUnavailableException(
				"Unable to verify friendship status at this time.");
	}
}
