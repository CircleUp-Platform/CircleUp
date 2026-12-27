package com.circleup.location.client;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Component;

import java.util.Objects;
import java.util.UUID;

/**
 * TEST-ONLY local development GroupMembershipClient active exclusively under the "local-dev" profile.
 * Returns true for all valid UUIDs so Location Service can be tested standalone without Group Service.
 */
@Component
@Profile("local-dev")
public class LocalDevGroupMembershipClient implements GroupMembershipClient {

	private static final Logger log = LoggerFactory.getLogger(LocalDevGroupMembershipClient.class);

	public LocalDevGroupMembershipClient() {
		log.warn("LocalDevGroupMembershipClient is active ('local-dev' profile). All group membership checks will return true. NEVER use this profile in production.");
	}

	@Override
	public boolean isGroupMember(UUID groupId, UUID userId) {
		Objects.requireNonNull(groupId, "Group ID must not be null");
		Objects.requireNonNull(userId, "User ID must not be null");
		return true;
	}
}
