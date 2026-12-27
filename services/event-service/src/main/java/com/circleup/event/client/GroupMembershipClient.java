package com.circleup.event.client;
import java.util.List;
import java.util.UUID;

/**
 * Integration boundary for verifying active group membership
 * with Group Service.
 */
public interface GroupMembershipClient {

    /**
     * Returns true only when Group Service confirms that
     * the user is a member of the requested group.
     *
     * Implementations must fail closed when membership
     * cannot be verified.
     */
    boolean isGroupMember(UUID groupId, UUID userId);

    /**
     * Returns true only when Group Service confirms that the user holds the OWNER role
     * inside the requested group.
     */
    default boolean isGroupOwner(UUID groupId, UUID userId) {
        return false;
    }

    /**
     * Lists active member UUIDs for the group using the caller's existing authorized request.
     * Returns an empty list if unsupported or unavailable so event creation is never failed.
     */
    default List<UUID> listGroupMemberIds(UUID groupId, UUID actorUserId) {
        return List.of();
    }
}
