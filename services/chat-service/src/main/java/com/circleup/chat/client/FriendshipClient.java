package com.circleup.chat.client;

import java.util.UUID;

/**
 * Internal boundary for verifying accepted mutual friendship via User Service.
 * Implementations must fail closed by throwing {@link FriendshipVerificationUnavailableException}
 * when verification cannot be completed.
 */
public interface FriendshipClient {

	boolean areFriends(UUID userId1, UUID userId2);
}
