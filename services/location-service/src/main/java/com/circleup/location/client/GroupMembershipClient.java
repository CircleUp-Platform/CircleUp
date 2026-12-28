package com.circleup.location.client;

import java.util.List;
import java.util.UUID;

/**
 * Verifies whether a user belongs to a given CircleUp group.
 */
public interface GroupMembershipClient {

	boolean isGroupMember(UUID groupId, UUID userId);

	/**
	 * Verifies group membership using an explicit Authorization Bearer header
	 * (used outside HTTP servlet request contexts such as WebSocket STOMP frames).
	 */
	default boolean isGroupMember(UUID groupId, UUID userId, String authorizationHeader) {
		return isGroupMember(groupId, userId);
	}

	/**
	 * Best-effort list of active group member IDs for post-commit notifications.
	 * Returns an empty list if unavailable or unsupported by the active transport.
	 */
	default List<UUID> listGroupMemberIds(UUID groupId) {
		return List.of();
	}
}
