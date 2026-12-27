package com.circleup.location.storage;

import java.time.Duration;
import java.util.Optional;
import java.util.UUID;

/**
 * Ephemeral store holding only the latest coordinate per active (groupId, userId) sharing session.
 */
public interface EphemeralLocationStore {

	void saveCoordinate(UUID groupId, UUID userId, LiveCoordinate coordinate, Duration ttl);

	Optional<LiveCoordinate> getCoordinate(UUID groupId, UUID userId);

	void deleteCoordinate(UUID groupId, UUID userId);
}
