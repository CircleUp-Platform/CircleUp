package com.circleup.location.storage;

import com.circleup.location.config.LocationProperties;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.data.redis.RedisConnectionFailureException;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.ValueOperations;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.json.JsonMapper;

import java.time.Duration;
import java.time.Instant;
import java.util.Optional;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class RedisEphemeralLocationStoreTest {

	private StringRedisTemplate redisTemplate;
	private ValueOperations<String, String> valueOps;
	private RedisEphemeralLocationStore store;
	private ObjectMapper objectMapper;

	@BeforeEach
	@SuppressWarnings("unchecked")
	void setUp() {
		redisTemplate = mock(StringRedisTemplate.class);
		valueOps = mock(ValueOperations.class);
		when(redisTemplate.opsForValue()).thenReturn(valueOps);
		objectMapper = JsonMapper.builder().findAndAddModules().build();

		LocationProperties props = new LocationProperties();
		props.setRedisKeyPrefix("circleup:location");
		store = new RedisEphemeralLocationStore(redisTemplate, objectMapper, props);
	}

	@Test
	void savesReadsAndDeletesLiveCoordinateWithStrictTtl() {
		UUID groupId = UUID.randomUUID();
		UUID userId = UUID.randomUUID();
		String expectedKey = "circleup:location:live:" + groupId + ":" + userId;
		LiveCoordinate coord = new LiveCoordinate(11.0168, 76.9558, 12.5, Instant.parse("2026-12-23T05:00:00Z"));
		Duration ttl = Duration.ofMinutes(30);

		store.saveCoordinate(groupId, userId, coord, ttl);
		String json = objectMapper.writeValueAsString(coord);
		verify(valueOps).set(expectedKey, json, ttl);

		when(valueOps.get(expectedKey)).thenReturn(json);
		Optional<LiveCoordinate> loaded = store.getCoordinate(groupId, userId);
		assertTrue(loaded.isPresent());
		assertEquals(coord, loaded.get());

		store.deleteCoordinate(groupId, userId);
		verify(redisTemplate).delete(expectedKey);
	}

	@Test
	void nonPositiveTtlDeletesCoordinateInsteadOfPersisting() {
		UUID groupId = UUID.randomUUID();
		UUID userId = UUID.randomUUID();
		String expectedKey = "circleup:location:live:" + groupId + ":" + userId;
		LiveCoordinate coord = new LiveCoordinate(11.0, 76.9, 5.0, Instant.now());

		store.saveCoordinate(groupId, userId, coord, Duration.ZERO);
		verify(redisTemplate).delete(eq(expectedKey));
	}

	@Test
	void throwsLocationStoreUnavailableOnRedisOutage() {
		UUID groupId = UUID.randomUUID();
		UUID userId = UUID.randomUUID();
		when(valueOps.get("circleup:location:live:" + groupId + ":" + userId))
				.thenThrow(new RedisConnectionFailureException("Redis down"));

		assertThrows(LocationStoreUnavailableException.class, () -> store.getCoordinate(groupId, userId));
	}
}
