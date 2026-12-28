package com.circleup.chat.client;

import java.util.UUID;

public interface GroupMembershipClient {
	boolean isGroupMember(UUID groupId, UUID userId);
	boolean isGroupMember(UUID groupId, UUID userId, String authorizationHeader);
}
