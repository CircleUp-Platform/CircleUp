package com.circleup.call.client;

import java.util.UUID;

/**
 * Fail-closed internal boundary for verifying accepted mutual friendship via User Service.
 */
public interface FriendshipClient {
	boolean areFriends(UUID userId1, UUID userId2);
}
