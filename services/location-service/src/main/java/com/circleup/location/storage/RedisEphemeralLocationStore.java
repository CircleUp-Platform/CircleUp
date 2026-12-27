package com.circleup.location.storage;

import com.circleup.location.config.LocationProperties;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataAccessException;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Service;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.ObjectMapper;

import java.time.Duration;
import java.util.Objects;
import java.util.Optional;
import java.util.UUID;

/**
 * Redis-backed ephemeral coordinate store using key {@code <prefix>:live:<groupId>:<userId>}
 * with strict TTL matching the remaining session lifetime.
 */
@Service
public class RedisEphemeralLocationStore implements EphemeralLocationStore {

	private static final Logger log = LoggerFactory.getLogger(RedisEphemeralLocationStore.class);
	private static final String DEFAULT_PREFIX = "circleup:location";

	private final StringRedisTemplate redisTemplate;
	private final ObjectMapper objectMapper;
	private final LocationProperties locationProperties;

	public RedisEphemeralLocationStore(
			StringRedisTemplate redisTemplate,
			ObjectMapper objectMapper,
			LocationProperties locationProperties
	) {
		this.redisTemplate = Objects.requireNonNull(redisTemplate, "redisTemplate must not be null");
		this.objectMapper = Objects.requireNonNull(objectMapper, "objectMapper must not be null");
		this.locationProperties = Objects.requireNonNull(locationProperties, "locationProperties must not be null");
	}

	@Override
	public void saveCoordinate(UUID groupId, UUID userId, LiveCoordinate coordinate, Duration ttl) {
		Objects.requireNonNull(groupId, "groupId must not be null");
		Objects.requireNonNull(userId, "userId must not be null");
		Objects.requireNonNull(coordinate, "coordinate must not be null");
		if (ttl == null || ttl.isZero() || ttl.isNegative()) {
			deleteCoordinate(groupId, userId);
			return;
		}

		try {
			String serialized = objectMapper.writeValueAsString(coordinate);
			redisTemplate.opsForValue().set(coordinateKey(groupId, userId), serialized, ttl);
		} catch (JacksonException ex) {
			throw new IllegalStateException("Failed to serialize live coordinate.", ex);
		} catch (DataAccessException ex) {
			log.error("Redis coordinate store unavailable on save ({})", ex.getClass().getSimpleName());
			throw new LocationStoreUnavailableException("Live location storage is temporarily unavailable.", ex);
		}
	}

	@Override
	public Optional<LiveCoordinate> getCoordinate(UUID groupId, UUID userId) {
		Objects.requireNonNull(groupId, "groupId must not be null");
		Objects.requireNonNull(userId, "userId must not be null");

		String raw;
		try {
			raw = redisTemplate.opsForValue().get(coordinateKey(groupId, userId));
		} catch (DataAccessException ex) {
			log.error("Redis coordinate store unavailable on read ({})", ex.getClass().getSimpleName());
			throw new LocationStoreUnavailableException("Live location storage is temporarily unavailable.", ex);
		}

		if (raw == null || raw.isBlank()) {
			return Optional.empty();
		}

		try {
			return Optional.of(objectMapper.readValue(raw, LiveCoordinate.class));
		} catch (JacksonException ex) {
			log.warn("Corrupt live coordinate entry in Redis for group {}; ignoring", groupId);
			return Optional.empty();
		}
	}

	@Override
	public void deleteCoordinate(UUID groupId, UUID userId) {
		Objects.requireNonNull(groupId, "groupId must not be null");
		Objects.requireNonNull(userId, "userId must not be null");

		try {
			redisTemplate.delete(coordinateKey(groupId, userId));
		} catch (DataAccessException ex) {
			log.error("Redis coordinate store unavailable on delete ({})", ex.getClass().getSimpleName());
			throw new LocationStoreUnavailableException("Live location storage is temporarily unavailable.", ex);
		}
	}

	public String coordinateKey(UUID groupId, UUID userId) {
		String configured = locationProperties.getRedisKeyPrefix();
		String prefix = (configured == null || configured.isBlank()) ? DEFAULT_PREFIX : configured.trim();
		return prefix + ":live:" + groupId + ":" + userId;
	}
}
