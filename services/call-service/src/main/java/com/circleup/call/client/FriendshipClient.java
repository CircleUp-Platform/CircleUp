package com.circleup.call.client;

import java.util.Collection;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

/**
 * Fail-closed internal boundary for verifying accepted mutual friendship via User Service.
 * Also provides an optional best-effort profile lookup for embedding display names/photos
 * in LiveKit participant tokens.
 */
public interface FriendshipClient {
	boolean areFriends(UUID userId1, UUID userId2);

	default Optional<UserDisplayProfile> findUserProfile(UUID userId) {
		return Optional.empty();
	}

	default Map<UUID, UserDisplayProfile> findUserProfiles(Collection<UUID> userIds) {
		return Map.of();
	}

	record UserDisplayProfile(UUID userId, String fullName, String profileImage) {
	}
}
